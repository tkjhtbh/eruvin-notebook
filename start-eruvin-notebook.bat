@echo off
setlocal
cd /d "%~dp0"
chcp 65001 >nul

set "NPM_CMD="
for /f "delims=" %%N in ('where npm.cmd 2^>nul') do if not defined NPM_CMD set "NPM_CMD=%%N"
if not defined NPM_CMD if exist "%ProgramFiles%\nodejs\npm.cmd" set "NPM_CMD=%ProgramFiles%\nodejs\npm.cmd"
if not defined NPM_CMD (
  echo לא נמצאה פקודת npm. יש להתקין Node.js בגרסת LTS מהאתר https://nodejs.org/
  pause
  exit /b 1
)
if not exist node_modules (
  echo מתקין את רכיבי המחברת בפעם הראשונה...
  call "%NPM_CMD%" install
  if errorlevel 1 (
    echo ההתקנה נכשלה. בדקו את החיבור לאינטרנט ונסו שוב.
    pause
    exit /b 1
  )
)

echo פותח את מחברת עירובין בכתובת הקבועה http://localhost:5173
rem Open the browser only after the server answers; opening it at once showed an error page that needed a manual refresh.
start "" powershell -NoProfile -WindowStyle Hidden -Command "for ($i = 0; $i -lt 120; $i++) { try { Invoke-WebRequest -UseBasicParsing -Uri http://localhost:5173/ -TimeoutSec 2 | Out-Null; Start-Process 'http://localhost:5173/'; break } catch { Start-Sleep -Milliseconds 500 } }"
call "%NPM_CMD%" run dev
if errorlevel 1 (
  echo.
  echo השרת לא הופעל. ייתכן שהמחברת כבר פתוחה ומשתמשת בפורט 5173.
  echo אם לא, סגרו חלון מחברת אחר ונסו שוב.
  pause
)
endlocal
