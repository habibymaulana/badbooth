import {defineConfig} from '@playwright/test';
export default defineConfig({testDir:'./tests',timeout:60000,workers:1,use:{headless:true,launchOptions:{executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'}},webServer:{command:'npm run dev -- --port 5198 --strictPort',url:'http://127.0.0.1:5198',reuseExistingServer:false},reporter:'list'});
