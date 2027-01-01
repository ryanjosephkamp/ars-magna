#!/bin/sh
# Compiles magna.c to packages/engine/src/magna.wasm. Needs a clang that knows wasm32 (Xcode's does) and Node.
set -eu
cd "$(dirname "$0")"
${CC:-clang} --target=wasm32 -msimd128 -mbulk-memory -O3 -ffast-math -ffreestanding -fvisibility=hidden -Wall -Wno-unused-function -c -o magna.o magna.c
node link.mjs magna.o ../packages/engine/src/magna.wasm
rm magna.o
