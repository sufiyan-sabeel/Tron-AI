cmake_minimum_required(VERSION 3.22.1)
project(tronabi C)

add_library(tronabi SHARED tronabi.c)
target_compile_options(tronabi PRIVATE -O2)
