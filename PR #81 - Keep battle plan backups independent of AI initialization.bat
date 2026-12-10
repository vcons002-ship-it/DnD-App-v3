@echo off
REM ============================================================
REM   Test launcher for PR #81 - Keep battle plan backups independent of AI initialization
REM
REM   Double-click to spin up this PR's branch in an isolated folder/port
REM   for testing. Your main install (run by start.bat) is untouched.
REM   Auto-removes itself + its test folder once the PR is merged/closed.
REM ============================================================
set "PR_NUMBER=81"
set "PR_BRANCH=fix/v3-battle-backup-validation"
set "PR_TITLE=Keep battle plan backups independent of AI initialization"
set "MAIN_DIR=%~dp0"
call "%~dp0tools\pr-test-runner.bat"
