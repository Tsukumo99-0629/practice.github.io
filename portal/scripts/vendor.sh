#!/usr/bin/env bash
# node_modules から必要なライブラリを vendor/ にコピーし、オフラインでも動くパッケージにする
set -e
cd "$(dirname "$0")/.."
T=node_modules/three; V=vendor/three
rm -rf vendor && mkdir -p $V/build $V/examples/jsm/{environments,geometries,lights,loaders,utils} vendor/8thwall
cp $T/build/three.module.js $T/build/three.core.js $V/build/
cp $T/examples/jsm/environments/RoomEnvironment.js $V/examples/jsm/environments/
cp $T/examples/jsm/geometries/RoundedBoxGeometry.js $V/examples/jsm/geometries/
cp $T/examples/jsm/lights/RectAreaLightUniformsLib.js $T/examples/jsm/lights/RectAreaLightTexturesLib.js $V/examples/jsm/lights/
cp $T/examples/jsm/loaders/GLTFLoader.js $V/examples/jsm/loaders/
cp $T/examples/jsm/utils/BufferGeometryUtils.js $T/examples/jsm/utils/SkeletonUtils.js $V/examples/jsm/utils/
cp $T/LICENSE $V/
cp -r node_modules/@8thwall/engine-binary/dist/* vendor/8thwall/
echo "vendor ready"; du -sh vendor/*
