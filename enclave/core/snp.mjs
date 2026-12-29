// SPDX-License-Identifier: Apache-2.0
// The boot's keys in the report of an AMD processor (WITNESS.md section 16): a confidential container on Azure has no launcher that
// fetches a token. It asks the processor itself, over /dev/sev-guest, and finds beside it the three files that a reader needs to check
// the report: the certificates of the processor's key, the rules the virtual machine was started under, and Microsoft's signed statement
// about that virtual machine. Written new for YORIAI (Yakumo Co., Ltd.).
import { execFile } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { reportData } from '../../js/yoriai_snp.js'

const FILES = { host_certs: 'host-amd-cert-base64', reference_info: 'reference-info-base64', security_policy: 'security-policy-base64' }

// Azure names the folder in the environment, and puts it at the top of the container's file system.
export function contextDir (env = process.env, root = '/') {
  if (env.UVM_SECURITY_CONTEXT_DIR) return env.UVM_SECURITY_CONTEXT_DIR
  const d = readdirSync(root).find((x) => x.startsWith('security-context-')); if (!d) throw new Error('no security context: not a confidential container of Azure')
  return join(root, d)
}

export class SnpReporter {
  constructor ({ tool = '/app/bin/snp_report', dir = null } = {}) { this.tool = tool; this.dir = dir }
  // {report, host_certs, reference_info, security_policy}, each base64, for these nonces
  async snp (nonces) {
    const hex = await new Promise((resolve, reject) => execFile(this.tool, [Buffer.from(reportData(nonces)).toString('hex')], { timeout: 60000 }, (e, out, err) => (e ? reject(new Error('the processor\'s report: ' + (String(err).trim() || e.message).slice(0, 160))) : resolve(out.trim()))))
    if (!/^[0-9a-f]{2368}$/.test(hex)) throw new Error('the processor\'s report has another size')
    const dir = this.dir ?? contextDir(), out = { report: Buffer.from(hex, 'hex').toString('base64') }
    for (const [k, f] of Object.entries(FILES)) out[k] = Buffer.from(readFileSync(join(dir, f), 'utf8').trim(), 'base64').toString('base64')
    return out
  }
}
