#include "examples.hpp"
#include "slow_checker.hpp"

using namespace frost;

TEST(SlowChecker, OfficialExample1) { test::expectOfficialExample1(test::slowTrace); }
TEST(SlowChecker, OfficialExample2) { test::expectOfficialExample2(test::slowTrace); }
TEST(SlowChecker, AshaStory) { test::expectAshaStory(test::slowTrace); }
