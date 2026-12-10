@echo off
REM ============================================================
REM   Test launcher for PR #78 - Add the 3D map object workshop and six library models
REM
REM   Double-click to spin up this PR's branch in an isolated folder/port
REM   for testing. Your main install (run by start.bat) is untouched.
REM   Auto-removes itself + its test folder once the PR is merged/closed.
REM ============================================================
set "PR_NUMBER=78"
set "PR_BRANCH=feat/v3-workshop-objects-and-library"
set "PR_TITLE=Add the 3D map object workshop and six library models"
set "MAIN_DIR=%~dp0"
call "%~dp0tools\pr-test-runner.bat"
