@echo off
rem Construit l'installateur Windows de Pulsar-Vak (release\Pulsar-Vak-Setup-x.y.z.exe).
rem Il faut Node.js LTS (https://nodejs.org) et Git (https://git-scm.com).
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js manque : installe la version LTS depuis https://nodejs.org puis relance. & pause & exit /b 1)
where git >nul 2>nul && (echo Mise a jour du code... & git pull || goto err)
echo Installation des dependances (quelques minutes la premiere fois)...
call npm ci || goto err
echo Construction de l'installateur...
call npm run dist:win || goto err
echo.
echo Termine : l'installateur est dans le dossier release.
start "" "%~dp0release"
pause
exit /b 0
:err
echo.
echo Echec : copie le message ci-dessus et envoie-le a Claude.
pause
exit /b 1
