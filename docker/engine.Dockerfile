# dev: the C++ toolchain used by make and CI.
FROM ubuntu:24.04 AS dev
RUN apt-get update && apt-get install -y --no-install-recommends \
      build-essential cmake ninja-build pkg-config git ca-certificates \
      clang libclang-rt-18-dev llvm-18 gcovr \
      libgrpc++-dev libprotobuf-dev protobuf-compiler protobuf-compiler-grpc \
      libgtest-dev libbenchmark-dev \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /src

# build: an optimised engine and its tools.
FROM dev AS build
COPY engine /src/engine
RUN cmake -S engine -B /build -G Ninja -DCMAKE_BUILD_TYPE=Release \
    && cmake --build /build --target frostline-engine loadgen frostline-cli

# server: the programs, on the same base so their libraries are there.
FROM dev AS server
COPY --from=build /build/frostline-engine /build/loadgen /build/frostline-cli /usr/local/bin/
EXPOSE 50051
CMD ["frostline-engine", "--data", "/data", "--demo"]
