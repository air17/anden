const {defineConfig}=require('@playwright/test');

module.exports=defineConfig({
 testDir:'tests',
 testMatch:['refresh-lock.spec.cjs','operator-fixtures.spec.cjs','subscriptions.spec.cjs','ios-install.spec.cjs','wide-route.spec.cjs','integrated-shell.spec.cjs','bus.spec.cjs','nearby-stations.spec.cjs','rail-maps.spec.cjs'],
 forbidOnly:true,
 projects:[{name:'primary'},{name:'legacy-map',testMatch:['bus.spec.cjs','rail-maps.spec.cjs'],use:{extraHTTPHeaders:{'X-Anden-Test-Map-Version':'1.9.4'}}}],
 use:{baseURL:'http://127.0.0.1:8787',browserName:'chromium',locale:'en-GB',serviceWorkers:'block'},
 webServer:{
  command:'python3 tests/operator_fixture_server.py',
  url:'http://127.0.0.1:8787',
  reuseExistingServer:false,
  timeout:20_000,
 },
});
