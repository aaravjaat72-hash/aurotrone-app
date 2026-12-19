process.env.AUROTRONE_TEST_PROJECTS_SERIAL = "1";
process.env.AUROTRONE_VITEST_MAX_WORKERS = "1";

await import("./test-projects.mts");
