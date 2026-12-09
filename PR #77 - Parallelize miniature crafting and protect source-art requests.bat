@echo off
REM ============================================================
REM   Test launcher for PR #77 - Parallelize miniature crafting and protect source-art requests
REM
REM   Double-click to spin up this PR's branch in an isolated folder/port
REM   for testing. Your main install (run by start.bat) is untouched.
REM   Auto-removes itself + its test folder once the PR is merged/closed.
REM ============================================================
set "PR_NUMBER=77"
set "PR_BRANCH=feat/v3-miniature-workflow"
set "PR_TITLE=Parallelize miniature crafting and protect source-art requests"
set "MAIN_DIR=%~dp0"
call "%~dp0tools\pr-test-runner.bat"
