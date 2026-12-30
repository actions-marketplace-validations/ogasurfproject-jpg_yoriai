// SPDX-License-Identifier: CC0-1.0
pragma solidity ^0.8.24;

// For the tests only: a small ERC-8183 job contract in the shape of the standard's reference implementation (the same Job struct and
// getJob, the six states, hooks before and after each hookable action, claimRefund without a hook), a token to pay with, and a hook that
// refuses complete. No fee, no admin, no upgrade.

contract MiniToken {
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;

    function mint(address to, uint256 amount) external {
        balanceOf[to] += amount;
    }

    function approve(address spender, uint256 amount) external returns (bool) {
        allowance[msg.sender][spender] = amount;
        return true;
    }

    function transfer(address to, uint256 amount) external returns (bool) {
        balanceOf[msg.sender] -= amount;
        balanceOf[to] += amount;
        return true;
    }

    function transferFrom(address from, address to, uint256 amount) external returns (bool) {
        allowance[from][msg.sender] -= amount;
        balanceOf[from] -= amount;
        balanceOf[to] += amount;
        return true;
    }
}

interface IACPHook {
    function beforeAction(uint256 jobId, bytes4 selector, bytes calldata data) external;
    function afterAction(uint256 jobId, bytes4 selector, bytes calldata data) external;
}

contract MiniJob {
    enum JobStatus { Open, Funded, Submitted, Completed, Rejected, Expired }

    struct Job {
        uint256 id;
        address client;
        address provider;
        address evaluator;
        string description;
        uint256 budget;
        uint256 expiredAt;
        JobStatus status;
        address hook;
    }

    MiniToken public immutable token;
    uint256 public jobCounter;
    mapping(uint256 => Job) internal jobs;

    event JobCompleted(uint256 indexed jobId, address indexed evaluator, bytes32 reason);
    event JobRejected(uint256 indexed jobId, address indexed rejector, bytes32 reason);
    event JobExpired(uint256 indexed jobId);

    constructor(MiniToken token_) {
        token = token_;
    }

    function getJob(uint256 jobId) external view returns (Job memory) {
        return jobs[jobId];
    }

    function createJob(address provider, address evaluator, uint256 expiredAt, string calldata description, address hook) external returns (uint256 jobId) {
        require(evaluator != address(0), "ZeroAddress");
        require(expiredAt > block.timestamp, "ExpiryTooShort");
        jobId = ++jobCounter;
        jobs[jobId] = Job(jobId, msg.sender, provider, evaluator, description, 0, expiredAt, JobStatus.Open, hook);
    }

    function setProvider(uint256 jobId, address provider) external {
        Job storage j = jobs[jobId];
        require(msg.sender == j.client, "Unauthorized");
        require(j.status == JobStatus.Open && j.provider == address(0) && provider != address(0), "WrongStatus");
        j.provider = provider;
    }

    function setBudget(uint256 jobId, uint256 amount, bytes calldata optParams) external {
        Job storage j = jobs[jobId];
        require(msg.sender == j.client || msg.sender == j.provider, "Unauthorized");
        require(j.status == JobStatus.Open, "WrongStatus");
        _before(j, abi.encode(amount, optParams));
        j.budget = amount;
        _after(j, abi.encode(amount, optParams));
    }

    function fund(uint256 jobId, uint256 expectedBudget, bytes calldata optParams) external {
        Job storage j = jobs[jobId];
        require(msg.sender == j.client, "Unauthorized");
        require(j.status == JobStatus.Open, "WrongStatus");
        require(j.provider != address(0), "ProviderNotSet");
        require(j.budget == expectedBudget && j.budget > 0, "Budget");
        _before(j, optParams);
        j.status = JobStatus.Funded;
        require(token.transferFrom(msg.sender, address(this), j.budget));
        _after(j, optParams);
    }

    function submit(uint256 jobId, bytes32 deliverable, bytes calldata optParams) external {
        Job storage j = jobs[jobId];
        require(msg.sender == j.provider, "Unauthorized");
        require(j.status == JobStatus.Funded, "WrongStatus");
        _before(j, abi.encode(deliverable, optParams));
        j.status = JobStatus.Submitted;
        _after(j, abi.encode(deliverable, optParams));
    }

    function complete(uint256 jobId, bytes32 reason, bytes calldata optParams) external {
        Job storage j = jobs[jobId];
        require(msg.sender == j.evaluator, "Unauthorized");
        require(j.status == JobStatus.Submitted, "WrongStatus");
        _before(j, abi.encode(reason, optParams));
        j.status = JobStatus.Completed;
        require(token.transfer(j.provider, j.budget));
        emit JobCompleted(jobId, msg.sender, reason);
        _after(j, abi.encode(reason, optParams));
    }

    function reject(uint256 jobId, bytes32 reason, bytes calldata optParams) external {
        Job storage j = jobs[jobId];
        if (j.status == JobStatus.Open) {
            require(msg.sender == j.client, "Unauthorized");
        } else {
            require(msg.sender == j.evaluator, "Unauthorized");
            require(j.status == JobStatus.Funded || j.status == JobStatus.Submitted, "WrongStatus");
        }
        _before(j, abi.encode(reason, optParams));
        JobStatus was = j.status;
        j.status = JobStatus.Rejected;
        if (was != JobStatus.Open) require(token.transfer(j.client, j.budget));
        emit JobRejected(jobId, msg.sender, reason);
        _after(j, abi.encode(reason, optParams));
    }

    function claimRefund(uint256 jobId) external {
        Job storage j = jobs[jobId];
        require(j.status == JobStatus.Funded || j.status == JobStatus.Submitted, "WrongStatus");
        require(block.timestamp >= j.expiredAt, "NotExpired");
        j.status = JobStatus.Expired;
        require(token.transfer(j.client, j.budget));
        emit JobExpired(jobId);
    }

    function _before(Job storage j, bytes memory data) internal {
        if (j.hook != address(0)) IACPHook(j.hook).beforeAction(j.id, msg.sig, data);
    }

    function _after(Job storage j, bytes memory data) internal {
        if (j.hook != address(0)) IACPHook(j.hook).afterAction(j.id, msg.sig, data);
    }
}

/// A hook that refuses complete while it is switched on. It stands for a hook chosen by one side that blocks the other.
contract RefusingHook is IACPHook {
    bool public on = true;

    function set(bool on_) external {
        on = on_;
    }

    function beforeAction(uint256, bytes4 selector, bytes calldata) external view {
        if (on && selector == MiniJob.complete.selector) revert("refused");
    }

    function afterAction(uint256, bytes4, bytes calldata) external {}
}
