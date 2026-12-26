#!/bin/sh
# Builds the calculator to web/public/calc/sm-dan.wasm
set -e
cd "$(dirname "$0")/../calc"
cargo build --release --target wasm32-unknown-unknown -p sm-dan
cp target/wasm32-unknown-unknown/release/sm_dan.wasm ../web/public/calc/sm-dan.wasm
