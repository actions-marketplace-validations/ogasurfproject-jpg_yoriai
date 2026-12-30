// SPDX-License-Identifier: CC0-1.0
pragma solidity ^0.8.24;

// An evaluator for ERC-8183 jobs that trusts nobody in the middle. The client and the provider of a job agree beforehand on a clause
// (its SHA-256 fingerprint is fixed here), and if they fall out, each works out the ruling of that clause on its own computer. Both get the
// same ruling file, byte for byte. Each commits to the SHA-256 of that file and to what follows (complete, reject, or no decision), then
// reveals. When both reveal the same thing, this contract calls complete or reject on the job at once. Otherwise it calls nothing, and the
// job ends as ERC-8183 ends every job that nobody completes: claimRefund after expiredAt. Every case is written in README.md.
//
// No owner, no admin, no upgrade, no fee, no dependency.

/// The part of an ERC-8183 job contract this evaluator uses. getJob is the view of the reference implementation; complete and reject are
/// the core functions of the standard.
interface IERC8183Jobs {
    struct Job {
        uint256 id;
        address client;
        address provider;
        address evaluator;
        string description;
        uint256 budget;
        uint256 expiredAt;
        uint8 status; // 0 Open, 1 Funded, 2 Submitted, 3 Completed, 4 Rejected, 5 Expired
        address hook;
    }

    function getJob(uint256 jobId) external view returns (Job memory);
    function complete(uint256 jobId, bytes32 reason, bytes calldata optParams) external;
    function reject(uint256 jobId, bytes32 reason, bytes calldata optParams) external;
}

contract YoriaiEvaluator {
    uint8 internal constant FUNDED = 1;
    uint8 internal constant SUBMITTED = 2;

    /// What a side reveals. UNDECIDED: the ruling has no decision ("decision": null).
    uint8 public constant COMPLETE = 1;
    uint8 public constant REJECT = 2;
    uint8 public constant UNDECIDED = 3;

    /// What happens when both reveal UNDECIDED: NOTHING leaves the job to expire (the client is refunded by claimRefund).
    uint8 public constant NOTHING = 0;

    /// The only bond sink besides address(0): bonds sent here stay in this contract for good (counted in `burned`). Any other sink could
    /// belong to one side, which would then gain by revealing something different on purpose.
    address public constant BURN = 0x000000000000000000000000000000000000dEaD;

    /// The least gas that has to reach the job contract when this contract calls complete or reject, so that the caller of reveal or
    /// execute cannot make the call fail by sending too little gas.
    uint256 public constant MIN_JOB_GAS = 500_000;

    /// Everything both sides agree to before anything is committed. termsHash = keccak256(abi.encode(jobId, terms)).
    struct Terms {
        bytes32 clause; // SHA-256 of the clause's one form: the fingerprint that `npx yoriai clause read` prints
        bytes32 completeOption; // SHA-256 of the id of the option whose ruling means COMPLETE; every other decided option means REJECT
        uint8 onUndecided; // NOTHING, COMPLETE or REJECT: what both revealing UNDECIDED leads to
        uint64 commitBy; // last second to commit
        uint64 revealBy; // last second to reveal; not after the job's expiredAt
        uint256 bond; // in wei, paid by each side; 0 for none
        address bondSink; // address(0): each gets its own bond back when the two reveal different things; BURN: both bonds are burned
        address hook; // the job's hook, as both sides have read it; address(0) for none
        uint256 budget; // the job's budget, as both sides have read it
    }

    enum Stage {
        None,
        Proposed, // one side proposed terms and paid its bond
        Active, // both sides agreed to the terms; committing and revealing
        Agreed, // both revealed the same thing that leads to complete or reject; waiting until the job contract takes the call
        Done, // complete or reject was called on the job
        Closed // ended without a call to the job; the job expires as ERC-8183 says
    }

    struct Side {
        bytes32 commitment;
        bytes32 ruling;
        uint8 verdict; // 0 until revealed
    }

    struct Case {
        Stage stage;
        bytes32 termsHash;
        address proposer;
        uint64 proposedAt;
        address client;
        address provider;
        uint64 commitBy;
        uint64 revealBy;
        uint64 expiredAt;
        uint8 onUndecided;
        uint8 action; // COMPLETE or REJECT once Agreed
        bytes32 clause;
        bytes32 ruling; // the ruling both revealed, once Agreed
        uint256 bond;
        address bondSink;
        Side clientSide;
        Side providerSide;
    }

    IERC8183Jobs public immutable jobs;
    mapping(uint256 => Case) internal cases;
    /// Bonds waiting to be taken out with withdraw().
    mapping(address => uint256) public owed;
    /// Bonds sent to BURN. They never leave this contract.
    uint256 public burned;
    uint256 private locked = 1;

    event Proposed(uint256 indexed jobId, address indexed by, bytes32 termsHash, Terms terms);
    event Accepted(uint256 indexed jobId, address indexed by, bytes32 indexed clause, bytes32 termsHash);
    event Committed(uint256 indexed jobId, address indexed by);
    event Revealed(uint256 indexed jobId, address indexed by, bytes32 ruling, uint8 verdict);
    event Agreement(uint256 indexed jobId, bytes32 ruling, uint8 verdict, uint8 action);
    event Disagreement(uint256 indexed jobId, bytes32 clientRuling, uint8 clientVerdict, bytes32 providerRuling, uint8 providerVerdict);
    event Settled(uint256 indexed jobId, uint8 action, bytes32 reason);
    event NotYetTaken(uint256 indexed jobId, uint8 action);
    event Closed(uint256 indexed jobId, string why);
    event Withdrawn(address indexed to, uint256 amount);

    error NotAParty();
    error WrongStage();
    error BadTerms(string why);
    error TooLate();
    error TooEarly();
    error AlreadyDone();
    error WrongReveal();
    error NothingOwed();
    error Busy();
    error LowGas();

    modifier once() {
        if (locked != 1) revert Busy();
        locked = 2;
        _;
        locked = 1;
    }

    constructor(IERC8183Jobs jobs_) {
        jobs = jobs_;
    }

    // ---------------------------------------------------------------- terms

    function termsHash(uint256 jobId, Terms calldata t) public pure returns (bytes32) {
        return keccak256(abi.encode(jobId, t));
    }

    /// One side proposes the terms and pays its bond. The job has to name this contract as its evaluator and have a provider.
    function propose(uint256 jobId, Terms calldata t) external payable once {
        Case storage c = cases[jobId];
        if (c.stage != Stage.None) revert WrongStage();
        IERC8183Jobs.Job memory j = jobs.getJob(jobId);
        if (j.evaluator != address(this)) revert BadTerms("the job names another evaluator");
        if (j.provider == address(0) || j.provider == j.client) revert BadTerms("the job needs a provider other than the client");
        if (msg.sender != j.client && msg.sender != j.provider) revert NotAParty();
        if (t.clause == bytes32(0)) revert BadTerms("no clause");
        if (t.onUndecided > REJECT) revert BadTerms("onUndecided");
        // expiredAt is kept in 64 bits below: a larger one would be cut and make the case end long before the job does.
        if (j.expiredAt > type(uint64).max) revert BadTerms("expiredAt");
        // revealBy is before expiredAt, so that nobody can take the refund in the same second as the last reveal.
        if (t.commitBy <= block.timestamp || t.revealBy <= t.commitBy || t.revealBy >= j.expiredAt) revert BadTerms("deadlines");
        if (t.bondSink != address(0) && t.bondSink != BURN) revert BadTerms("bondSink");
        if (t.hook != j.hook) revert BadTerms("hook");
        if (msg.value != t.bond) revert BadTerms("bond");
        c.stage = Stage.Proposed;
        c.termsHash = termsHash(jobId, t);
        c.proposer = msg.sender;
        c.proposedAt = uint64(block.timestamp);
        c.client = j.client;
        c.provider = j.provider;
        c.commitBy = t.commitBy;
        c.revealBy = t.revealBy;
        c.expiredAt = uint64(j.expiredAt);
        c.onUndecided = t.onUndecided;
        c.clause = t.clause;
        c.bond = t.bond;
        c.bondSink = t.bondSink;
        emit Proposed(jobId, msg.sender, c.termsHash, t);
    }

    /// The other side accepts the same terms (it passes them again, so it cannot be shown one thing and sign another) and pays its bond.
    /// The job has to be funded with the budget both read, and still have the hook both read.
    function accept(uint256 jobId, Terms calldata t) external payable once {
        Case storage c = cases[jobId];
        if (c.stage != Stage.Proposed) revert WrongStage();
        if (msg.sender != c.client && msg.sender != c.provider) revert NotAParty();
        if (msg.sender == c.proposer) revert NotAParty();
        if (termsHash(jobId, t) != c.termsHash) revert BadTerms("other terms than proposed");
        if (block.timestamp > acceptBy(c)) revert TooLate();
        IERC8183Jobs.Job memory j = jobs.getJob(jobId);
        if (j.status != FUNDED && j.status != SUBMITTED) revert BadTerms("the job is not funded");
        if (j.budget != t.budget || j.hook != t.hook || j.evaluator != address(this)) revert BadTerms("the job changed");
        if (j.client != c.client || j.provider != c.provider) revert BadTerms("the job changed");
        if (msg.value != t.bond) revert BadTerms("bond");
        c.stage = Stage.Active;
        emit Accepted(jobId, msg.sender, t.clause, c.termsHash);
    }

    /// Either side may drop terms that were proposed and not yet accepted, so that a proposal nobody wants cannot hold the job until
    /// commitBy. The proposer's bond comes back, and new terms may be proposed.
    function cancel(uint256 jobId) external once {
        Case storage c = cases[jobId];
        if (c.stage != Stage.Proposed) revert WrongStage();
        if (msg.sender != c.client && msg.sender != c.provider) revert NotAParty();
        owed[c.proposer] += c.bond;
        delete cases[jobId];
        emit Closed(jobId, "the proposal was dropped");
    }

    // ---------------------------------------------------------------- commit and reveal

    /// commitment = commitmentOf(jobId, yourAddress, ruling, verdict, salt). It names the side, so a copy of the other side's commitment
    /// is of no use.
    function commitmentOf(uint256 jobId, address side, bytes32 ruling, uint8 verdict, bytes32 salt) public view returns (bytes32) {
        return keccak256(abi.encode(block.chainid, address(this), jobId, side, ruling, verdict, salt));
    }

    function commit(uint256 jobId, bytes32 commitment) external {
        Case storage c = cases[jobId];
        if (c.stage != Stage.Active) revert WrongStage();
        if (block.timestamp > c.commitBy) revert TooLate();
        Side storage s = sideOf(c);
        if (s.commitment != bytes32(0)) revert AlreadyDone();
        if (commitment == bytes32(0)) revert WrongReveal();
        s.commitment = commitment;
        emit Committed(jobId, msg.sender);
    }

    /// Only after both have committed, so that nothing revealed can be copied into a commitment.
    function reveal(uint256 jobId, bytes32 ruling, uint8 verdict, bytes32 salt) external once {
        Case storage c = cases[jobId];
        if (c.stage != Stage.Active) revert WrongStage();
        if (c.clientSide.commitment == bytes32(0) || c.providerSide.commitment == bytes32(0)) revert TooEarly();
        if (block.timestamp > c.revealBy) revert TooLate();
        Side storage s = sideOf(c);
        if (s.verdict != 0) revert AlreadyDone();
        if (verdict < COMPLETE || verdict > UNDECIDED) revert WrongReveal();
        if (commitmentOf(jobId, msg.sender, ruling, verdict, salt) != s.commitment) revert WrongReveal();
        s.ruling = ruling;
        s.verdict = verdict;
        emit Revealed(jobId, msg.sender, ruling, verdict);
        Side storage a = c.clientSide;
        Side storage b = c.providerSide;
        if (a.verdict == 0 || b.verdict == 0) return;
        if (a.ruling != b.ruling || a.verdict != b.verdict) {
            emit Disagreement(jobId, a.ruling, a.verdict, b.ruling, b.verdict);
            if (c.bondSink == address(0)) {
                owed[c.client] += c.bond;
                owed[c.provider] += c.bond;
            } else {
                burned += 2 * c.bond;
            }
            close(c, jobId, "the two sides revealed different things");
            return;
        }
        uint8 action = verdict == UNDECIDED ? c.onUndecided : verdict;
        emit Agreement(jobId, ruling, verdict, action);
        if (action == NOTHING) {
            payBack(c);
            close(c, jobId, "no decision, and the terms say nothing follows");
            return;
        }
        c.stage = Stage.Agreed;
        c.action = action;
        c.ruling = ruling;
        settle(c, jobId);
    }

    /// When the job contract did not take the call at once (complete needs a Submitted job; a hook may refuse), anyone may try again.
    function execute(uint256 jobId) external once {
        Case storage c = cases[jobId];
        if (c.stage != Stage.Agreed) revert WrongStage();
        settle(c, jobId);
    }

    // ---------------------------------------------------------------- deadlines

    /// Anyone may end a case whose time is over. Nothing here can hold the job's money: claimRefund on the job contract works without this.
    function finalize(uint256 jobId) external once {
        Case storage c = cases[jobId];
        if (c.stage == Stage.Proposed) {
            if (block.timestamp <= acceptBy(c)) revert TooEarly();
            owed[c.proposer] += c.bond;
            // Terms that lapsed leave the job open to new terms, as cancel does: a lapse must not close the job to this evaluator.
            delete cases[jobId];
            emit Closed(jobId, "the terms were not accepted in time");
        } else if (c.stage == Stage.Active) {
            bool a = c.clientSide.commitment != bytes32(0);
            bool b = c.providerSide.commitment != bytes32(0);
            if (!(a && b)) {
                if (block.timestamp <= c.commitBy) revert TooEarly();
                toWhoActed(c, a, b);
                close(c, jobId, "a side did not commit in time");
            } else {
                if (block.timestamp <= c.revealBy) revert TooEarly();
                toWhoActed(c, c.clientSide.verdict != 0, c.providerSide.verdict != 0);
                close(c, jobId, "a side did not reveal in time");
            }
        } else if (c.stage == Stage.Agreed) {
            if (block.timestamp < c.expiredAt) revert TooEarly();
            payBack(c);
            close(c, jobId, "the job expired before it took the call");
        } else {
            revert WrongStage();
        }
    }

    function withdraw() external once {
        uint256 amount = owed[msg.sender];
        if (amount == 0) revert NothingOwed();
        owed[msg.sender] = 0;
        (bool ok,) = msg.sender.call{value: amount}("");
        require(ok, "transfer failed");
        emit Withdrawn(msg.sender, amount);
    }

    // ---------------------------------------------------------------- views

    function stageOf(uint256 jobId) external view returns (Stage) {
        return cases[jobId].stage;
    }

    function caseOf(uint256 jobId)
        external
        view
        returns (
            bytes32 clause,
            address client,
            address provider,
            uint64 commitBy,
            uint64 revealBy,
            uint256 bond,
            bytes32 agreedRuling,
            uint8 action
        )
    {
        Case storage c = cases[jobId];
        return (c.clause, c.client, c.provider, c.commitBy, c.revealBy, c.bond, c.ruling, c.action);
    }

    function sideState(uint256 jobId, address side) external view returns (bytes32 commitment, bytes32 ruling, uint8 verdict) {
        Case storage c = cases[jobId];
        if (side != c.client && side != c.provider) return (bytes32(0), bytes32(0), 0);
        Side storage s = side == c.client ? c.clientSide : c.providerSide;
        return (s.commitment, s.ruling, s.verdict);
    }

    // ---------------------------------------------------------------- inside

    /// The last second to accept: halfway from the proposal to commitBy. The other side then has at least as long to commit as was
    /// taken to accept, so a late accept followed at once by a commit cannot take the proposer's bond.
    function acceptBy(Case storage c) internal view returns (uint256) {
        return uint256(c.proposedAt) + (uint256(c.commitBy) - uint256(c.proposedAt)) / 2;
    }

    function sideOf(Case storage c) internal view returns (Side storage) {
        if (msg.sender == c.client) return c.clientSide;
        if (msg.sender == c.provider) return c.providerSide;
        revert NotAParty();
    }

    /// reason: the SHA-256 of the ruling file. optParams: abi.encode(clause fingerprint, verdict both revealed), for a hook or an indexer.
    function settle(Case storage c, uint256 jobId) internal {
        bytes memory opt = abi.encode(c.clause, c.clientSide.verdict);
        bool ok;
        if (gasleft() < (MIN_JOB_GAS * 64) / 63 + 30_000) revert LowGas();
        if (c.action == COMPLETE) {
            try jobs.complete(jobId, c.ruling, opt) { ok = true; } catch {}
        } else {
            try jobs.reject(jobId, c.ruling, opt) { ok = true; } catch {}
        }
        if (!ok) {
            emit NotYetTaken(jobId, c.action);
            return;
        }
        c.stage = Stage.Done;
        payBack(c);
        emit Settled(jobId, c.action, c.ruling);
    }

    function payBack(Case storage c) internal {
        owed[c.client] += c.bond;
        owed[c.provider] += c.bond;
    }

    /// The side that acted gets both bonds; if both or neither acted, each gets its own back.
    function toWhoActed(Case storage c, bool clientActed, bool providerActed) internal {
        if (clientActed == providerActed) {
            payBack(c);
        } else {
            owed[clientActed ? c.client : c.provider] += 2 * c.bond;
        }
    }

    function close(Case storage c, uint256 jobId, string memory why) internal {
        c.stage = Stage.Closed;
        emit Closed(jobId, why);
    }
}
