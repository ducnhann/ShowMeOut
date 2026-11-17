@echo off
rem Starts the four tunnels the demo needs, each on its reserved domain.
rem
rem ERR_NGROK_334 ("endpoint is already online") means a previous agent still holds the domain: a terminal left open, or an
rem agent that did not shut down cleanly. A reserved domain takes one agent at a time, so this script closes the old ones first.
rem If you would rather keep several agents on one domain, ngrok calls that endpoint pooling: add --pooling-enabled=true to each
rem line below (it needs a plan that allows pooling).

setlocal
set "NGROK_CONFIG=%LOCALAPPDATA%\Packages\ngrok.ngrok_1g87z0zv29zzc\LocalCache\Local\ngrok"

tasklist /FI "IMAGENAME eq ngrok.exe" 2>nul | find /I "ngrok.exe" >nul
if not errorlevel 1 (
  echo Closing ngrok agents that are still running...
  taskkill /F /IM ngrok.exe >nul 2>&1
  rem Give the ngrok service a moment to release the reserved domains before asking for them again.
  timeout /t 3 /nobreak >nul
)

echo Starting 4 ngrok tunnels...
start "Ngrok - Port 3101 retailer"  cmd /k ngrok http 3101 --url https://outhouse-legacy-juvenile.ngrok-free.dev --config="%NGROK_CONFIG%\retailer-tunnel.yml"
start "Ngrok - Port 3100 api"       cmd /k ngrok http 3100 --url https://slicing-curry-viewpoint.ngrok-free.dev --config="%NGROK_CONFIG%\mcp-domain.yml"
start "Ngrok - Port 3200 web agent" cmd /k ngrok http 3200 --url https://scolding-nullify-galvanize.ngrok-free.dev --config="%NGROK_CONFIG%\demo-ucp-client.yml"
start "Ngrok - Port 3201 portal"    cmd /k ngrok http 3201 --url https://schematic-girdle-previous.ngrok-free.dev --config="%NGROK_CONFIG%\retailer-portal.yml"

echo.
echo All 4 ngrok terminals launched:
echo   API      3100  https://slicing-curry-viewpoint.ngrok-free.dev
echo   Retailer 3101  https://outhouse-legacy-juvenile.ngrok-free.dev
echo   Agent    3200  https://scolding-nullify-galvanize.ngrok-free.dev
echo   Portal   3201  https://schematic-girdle-previous.ngrok-free.dev
echo.
echo If a window still shows ERR_NGROK_334, an agent elsewhere (another machine, or the ngrok dashboard) holds that domain.
endlocal
