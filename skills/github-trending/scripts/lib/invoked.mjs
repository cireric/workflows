// 入口判据：Node 会把入口模块解析成真实路径（技能目录常以 junction / 符号链接安装），
// 而 process.argv[1] 仍是链接路径。直接比较两者会把正常调用误判为“非入口”，
// 导致 main() 不执行、进程静默退出 0。统一用 realpathSync.native 比较真实路径。
//
// 这里刻意不吞 realpath 的异常：吞掉就等于把「路径解析失败」变成「不是入口」，
// 结果又是 main() 不执行 + exit 0——正是本函数要消灭的那种静默失败。
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export function isInvokedDirectly(metaUrl, argv1 = process.argv[1]) {
  if (!argv1) return false;
  return realpathSync.native(fileURLToPath(metaUrl)) === realpathSync.native(argv1);
}
