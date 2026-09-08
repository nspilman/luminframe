import { defineConfig } from '@playwright/test'
export default defineConfig({
 testDir:'./tests/browser', testMatch:'*.pw.ts', workers:1, timeout:120000,
 use:{baseURL:'http://127.0.0.1:3014',headless:true,launchOptions:{args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']}},
 webServer:{command:'npm run dev -- --host 127.0.0.1 --port 3014 --strictPort',url:'http://127.0.0.1:3014',reuseExistingServer:false},
 reporter:'list',
})
