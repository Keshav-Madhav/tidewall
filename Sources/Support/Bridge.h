// The few C calls Swift can't make itself, as plain functions (build.sh and tools/dev-build.sh pass this file to swiftc
// with -import-objc-header).
#include <fcntl.h>
#include <sys/mman.h>

/// shm_open with a mode: it's variadic in C, and Swift can't call a variadic function. (AddonLive: an add-on's live
/// preview frames, in shared memory only this user can open.)
static inline int tw_shm_create(const char *name, int flags, mode_t mode) { return shm_open(name, flags, mode); }
