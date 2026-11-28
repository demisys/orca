import { app } from 'electron'
import { confirmNoDaemonSessionsRemain } from '../../ipc/pty/ipc/pty-management'
import { releaseStoppedMacDaemonJobs } from '../../daemon/launch/local-terminal-daemon-stop'

const QUIT_COMPLETELY_DAEMON_EXIT_WAIT_MS = 3_000

/** True once Kill all left no daemon session; then boots out the macOS job as the idle daemon exits. */
export async function daemonReadyForQuitCompletely(): Promise<boolean> {
  if (!(await confirmNoDaemonSessionsRemain())) {
    return false
  }
  // Why wait: the daemon exits on idle just after its last session ends.
  await releaseStoppedMacDaemonJobs(app.getPath('userData'), QUIT_COMPLETELY_DAEMON_EXIT_WAIT_MS)
  return true
}
