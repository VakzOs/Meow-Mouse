@echo off
rem Construit l'installateur Windows de Pulsar/Vak (release\Pulsar-Vak-Setup-x.y.z.exe).
rem Il faut Node.js LTS (https://nodejs.org) et Git (https://git-scm.com).
rem Avec --installer "chemin\Pulsar-Vak.exe" (mise a jour lancee par l'appli) :
rem installe sans question puis relance l'appli.

rem git pull peut modifier ce fichier pendant qu'il s'execute : on travaille sur une copie.
if not "%PV_COPY%"=="1" (
  set "PV_COPY=1"
  set "PV_REPO=%~dp0"
  copy /y "%~f0" "%TEMP%\pulsar-vak-construire.bat" >nul
  call "%TEMP%\pulsar-vak-construire.bat" %*
  exit /b
)
cd /d "%PV_REPO%"
where node >nul 2>nul || (echo Node.js manque : installe la version LTS depuis https://nodejs.org puis relance. & pause & exit /b 1)
where git >nul 2>nul && (echo Mise a jour du code... & git pull || goto err)
rem Dependances deja installees pour ce package-lock.json : on ne refait pas npm ci
rem (evite de retelecharger Electron a chaque mise a jour).
if exist "node_modules\.pulsar-vak-lock.json" fc /b package-lock.json "node_modules\.pulsar-vak-lock.json" >nul 2>nul && (echo Dependances deja a jour. & goto build)
echo Installation des dependances (quelques minutes la premiere fois)...
echo Electron (environ 110 Mo) se telecharge ensuite sans afficher de progression : patiente.
call npm ci --no-audit --no-fund || goto err
copy /y package-lock.json "node_modules\.pulsar-vak-lock.json" >nul
:build
echo Construction de l'installateur...
call npm run dist:win || goto err
if /i "%~1"=="--installer" goto install
echo.
echo Termine : l'installateur est dans le dossier release.
start "" "%PV_REPO%release"
pause
exit /b 0
:install
for /f "delims=" %%v in ('node -p "require('./package.json').version"') do set "VER=%%v"
echo Fermeture de Pulsar/Vak...
taskkill /im Pulsar-Vak.exe /f >nul 2>nul
timeout /t 2 /nobreak >nul
echo Installation de la version %VER%...
"%PV_REPO%release\Pulsar-Vak-Setup-%VER%.exe" /S || goto err
echo Termine : relance de Pulsar/Vak.
if not "%~2"=="" start "" "%~2"
timeout /t 3 >nul
exit /b 0
:err
rem Au prochain lancement, npm ci repart de zero (dependances peut-etre abimees).
del "%PV_REPO%node_modules\.pulsar-vak-lock.json" >nul 2>nul
echo.
echo Echec : copie le message ci-dessus et envoie-le a Claude.
pause
exit /b 1
