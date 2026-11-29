@echo off
rem Starts the Waterbonia app. Apache (XAMPP) forwards http://waterbonia.localhost to it.
cd /d "%~dp0"
if not exist node_modules call npm install
echo Waterbonia: open http://waterbonia.localhost  (or http://localhost:3000 without Apache)
npm start
pause
