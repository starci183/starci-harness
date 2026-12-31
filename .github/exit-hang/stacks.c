// Prints, for each thread of a process, the addresses on its stack that point into the node binary (ptrace, read only).
#include <dirent.h>
#include <stdio.h>
#include <stdlib.h>
#include <sys/ptrace.h>
#include <sys/types.h>
#include <sys/user.h>
#include <sys/wait.h>
int main(int argc, char **argv) {
  char path[64]; snprintf(path, sizeof path, "/proc/%s/task", argv[1]);
  DIR *dir = opendir(path); if (!dir) return 1;
  for (struct dirent *e; (e = readdir(dir));) {
    pid_t tid = atoi(e->d_name); if (!tid) continue;
    if (ptrace(PTRACE_ATTACH, tid, 0, 0)) { perror("attach"); continue; }
    waitpid(tid, 0, __WALL);
    struct user_regs_struct r; ptrace(PTRACE_GETREGS, tid, 0, &r);
    printf("T %d\n%llx\n", tid, r.rip);
    for (int i = 0; i < 4096; i++) { long w = ptrace(PTRACE_PEEKDATA, tid, (void *)(r.rsp + 8ULL * i), 0); if (w > 0x400000 && w < 0x8000000) printf("%lx\n", w); }
    ptrace(PTRACE_DETACH, tid, 0, 0);
  }
  return 0;
}
