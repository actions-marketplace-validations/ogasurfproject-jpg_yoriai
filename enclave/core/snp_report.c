/* SPDX-License-Identifier: Apache-2.0
 * Asks the AMD processor of this confidential container for its report over 64 bytes: snp_report <128 hex digits>
 * writes the 1,184 bytes in hex to the standard output. The whole of what a program in Node.js cannot do by itself: one ioctl on
 * /dev/sev-guest (linux/sev-guest.h). Written new for YORIAI (Yakumo Co., Ltd.). */
#include <errno.h>
#include <fcntl.h>
#include <linux/sev-guest.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>
#include <sys/ioctl.h>
#include <unistd.h>

#define HEAD 32      /* status, size and reserved bytes before the report (SEV-SNP ABI, MSG_REPORT_RSP) */
#define REPORT 1184

static int nibble(char c) { return c >= '0' && c <= '9' ? c - '0' : c >= 'a' && c <= 'f' ? c - 'a' + 10 : -1; }

int main(int argc, char **argv) {
  struct snp_report_req req;
  struct snp_report_resp resp;
  struct snp_guest_request_ioctl io;
  uint32_t status, size;
  int fd, rc = -1, tries;
  if (argc != 2 || strlen(argv[1]) != 128) { fprintf(stderr, "usage: snp_report <128 hex digits>\n"); return 2; }
  memset(&req, 0, sizeof req);
  for (int i = 0; i < 64; i++) {
    int a = nibble(argv[1][2 * i]), b = nibble(argv[1][2 * i + 1]);
    if (a < 0 || b < 0) { fprintf(stderr, "not lowercase hex\n"); return 2; }
    req.user_data[i] = (unsigned char)(a << 4 | b);
  }
  fd = open("/dev/sev-guest", O_RDWR | O_CLOEXEC);
  if (fd < 0) { fprintf(stderr, "/dev/sev-guest: %s\n", strerror(errno)); return 3; }
  for (tries = 0; tries < 10 && rc; tries++) {      /* the host may ask to wait */
    if (tries) sleep(3);
    memset(&resp, 0, sizeof resp);
    memset(&io, 0, sizeof io);
    io.msg_version = 1;
    io.req_data = (uint64_t)(uintptr_t)&req;
    io.resp_data = (uint64_t)(uintptr_t)&resp;
    rc = ioctl(fd, SNP_GET_REPORT, &io);
  }
  if (rc) { fprintf(stderr, "SNP_GET_REPORT: %s, firmware %llx\n", strerror(errno), (unsigned long long)io.exitinfo2); return 4; }
  memcpy(&status, resp.data, 4);
  memcpy(&size, resp.data + 4, 4);
  if (status || size != REPORT) { fprintf(stderr, "report status %u, size %u\n", status, size); return 5; }
  for (int i = 0; i < REPORT; i++) printf("%02x", resp.data[HEAD + i]);
  printf("\n");
  return 0;
}
