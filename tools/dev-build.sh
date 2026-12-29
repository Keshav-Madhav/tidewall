#!/bin/bash
# The development binary, ./tidewall (the test harness and its flags included; it never updates itself).
set -euo pipefail
cd "$(dirname "$0")/.."
# (built for macOS 14, as build.sh does: for the host's own macOS, the compiler warned about what's deprecated only there)
swiftc -O $(find Sources -name '*.swift' | sort) -target arm64-apple-macos14 -o tidewall -framework Cocoa -framework WebKit -framework IOKit \
  -framework CoreLocation -framework MapKit -D TIDEWALL_DEV -import-objc-header Sources/Support/Bridge.h "$@"
