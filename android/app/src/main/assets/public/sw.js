/**
 * Copyright 2018 Google Inc. All Rights Reserved.
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *     http://www.apache.org/licenses/LICENSE-2.0
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

// If the loader is already loaded, just stop.
if (!self.define) {
  let registry = {};

  // Used for `eval` and `importScripts` where we can't get script URL by other means.
  // In both cases, it's safe to use a global var because those functions are synchronous.
  let nextDefineUri;

  const singleRequire = (uri, parentUri) => {
    uri = new URL(uri + ".js", parentUri).href;
    return registry[uri] || (
      
        new Promise(resolve => {
          if ("document" in self) {
            const script = document.createElement("script");
            script.src = uri;
            script.onload = resolve;
            document.head.appendChild(script);
          } else {
            nextDefineUri = uri;
            importScripts(uri);
            resolve();
          }
        })
      
      .then(() => {
        let promise = registry[uri];
        if (!promise) {
          throw new Error(`Module ${uri} didn’t register its module`);
        }
        return promise;
      })
    );
  };

  self.define = (depsNames, factory) => {
    const uri = nextDefineUri || ("document" in self ? document.currentScript.src : "") || location.href;
    if (registry[uri]) {
      // Module is already loading or loaded.
      return;
    }
    let exports = {};
    const require = depUri => singleRequire(depUri, uri);
    const specialDeps = {
      module: { uri },
      exports,
      require
    };
    registry[uri] = Promise.all(depsNames.map(
      depName => specialDeps[depName] || require(depName)
    )).then(deps => {
      factory(...deps);
      return exports;
    });
  };
}
define(['./workbox-afac4cd2'], (function (workbox) { 'use strict';

  self.skipWaiting();
  workbox.clientsClaim();
  /**
   * The precacheAndRoute() method efficiently caches and responds to
   * requests for URLs in the manifest.
   * See https://goo.gl/S9QRab
   */
  workbox.precacheAndRoute([{
    "url": "pwa-maskable-512x512.png",
    "revision": "31cc971d929fe27bb255e6666954381f"
  }, {
    "url": "pwa-512x512.png",
    "revision": "d3b2b37cea99f0f1b80a76cb9d264062"
  }, {
    "url": "pwa-192x192.png",
    "revision": "b8f37f8c811fa34dd14ba56b3fbef4fd"
  }, {
    "url": "index.html",
    "revision": "b22a4e3442faf818c278d4246b5f2171"
  }, {
    "url": "icon.svg",
    "revision": "69b9bac55bf880d6e71b25e7935a4423"
  }, {
    "url": "apple-touch-icon.png",
    "revision": "e032a48d3503781dfffa51db95c9b21c"
  }, {
    "url": "assets/workbox-window.prod.es5-Bd17z0YL.js",
    "revision": null
  }, {
    "url": "assets/web-FbRginxG.js",
    "revision": null
  }, {
    "url": "assets/web-CrJfp7rY.js",
    "revision": null
  }, {
    "url": "assets/sovereign_pakistan_hero_182601-CtK5j28q.jpg",
    "revision": null
  }, {
    "url": "assets/purify.es-Dqk5qvad.js",
    "revision": null
  }, {
    "url": "assets/index.es-BbSDuqNY.js",
    "revision": null
  }, {
    "url": "assets/index-e0-xJ31j.js",
    "revision": null
  }, {
    "url": "assets/index-W5zw5v1E.css",
    "revision": null
  }, {
    "url": "assets/html2canvas-CNAX1GZY.js",
    "revision": null
  }, {
    "url": "assets/hero_mobility_pakistan_1794584048013-BLSO9Wrh.jpg",
    "revision": null
  }, {
    "url": "assets/fleet_sedan_1794584048087-B5Vz0E10.jpg",
    "revision": null
  }, {
    "url": "assets/fleet_premium_1794584050155-DV174_do.jpg",
    "revision": null
  }, {
    "url": "assets/fleet_economy_1794584047757-C54ZQPv3.jpg",
    "revision": null
  }, {
    "url": "assets/fleet_comfort_1794584048991-DQobksTz.jpg",
    "revision": null
  }, {
    "url": "assets/aistudio/pmg_3_88102afb.png",
    "revision": null
  }, {
    "url": "assets/aistudio/Screenshot_2026-11-27-23-05-34-418_com.android.chrome_b9299686.jpg",
    "revision": null
  }, {
    "url": "assets/aistudio/Screenshot_2026-11-27-22-22-12-454_com.android.chrome_49ac1676.jpg",
    "revision": null
  }, {
    "url": "assets/aistudio/Meta_AI_925947838_917402431363083_8268209735092311524_n_20261122_182601_f4b79422.webp",
    "revision": null
  }, {
    "url": "assets/aistudio/Meta_AI_925784482_29015387781466701_8792853047057852836_n_20261122_055133.webp_fabebbf9.jpg",
    "revision": null
  }, {
    "url": "assets/aistudio/Meta_AI_916953855_971704292372115_7808137350925664173_n_20261122_055146.webp_4961032e.jpg",
    "revision": null
  }, {
    "url": "assets/aistudio/IMG_20261127_233219_005fa2a6.jpg",
    "revision": null
  }, {
    "url": "assets/aistudio/IMG_20261122_060330_306_a2637dae.jpg",
    "revision": null
  }, {
    "url": "assets/aistudio/IMG_20261122_060311_220_97064aac.jpg",
    "revision": null
  }, {
    "url": "assets/aistudio/9_8238dc78.jpeg",
    "revision": null
  }, {
    "url": "assets/aistudio/8_0bc58554.jpeg",
    "revision": null
  }, {
    "url": "assets/aistudio/7_9ac1545a.jpeg",
    "revision": null
  }, {
    "url": "assets/aistudio/6_cf0b27ac.jpeg",
    "revision": null
  }, {
    "url": "assets/aistudio/5_e28e3d3d.jpeg",
    "revision": null
  }, {
    "url": "assets/aistudio/4_fddc1c76.jpeg",
    "revision": null
  }, {
    "url": "assets/aistudio/3_c134116d.jpeg",
    "revision": null
  }, {
    "url": "assets/aistudio/2_3bc3de51.jpeg",
    "revision": null
  }, {
    "url": "assets/aistudio/1_85f0b054.jpeg",
    "revision": null
  }, {
    "url": "assets/aistudio/12_d9881a32.jpeg",
    "revision": null
  }, {
    "url": "assets/aistudio/11_d4d9cd9e.jpeg",
    "revision": null
  }, {
    "url": "assets/aistudio/10_ae7e31c4.jpeg",
    "revision": null
  }, {
    "url": "apple-touch-icon.png",
    "revision": "e032a48d3503781dfffa51db95c9b21c"
  }, {
    "url": "icon.svg",
    "revision": "69b9bac55bf880d6e71b25e7935a4423"
  }, {
    "url": "pwa-192x192.png",
    "revision": "b8f37f8c811fa34dd14ba56b3fbef4fd"
  }, {
    "url": "pwa-512x512.png",
    "revision": "d3b2b37cea99f0f1b80a76cb9d264062"
  }, {
    "url": "pwa-maskable-512x512.png",
    "revision": "31cc971d929fe27bb255e6666954381f"
  }, {
    "url": "manifest.webmanifest",
    "revision": "2a9ddf36ad9f8882697782e3e9a5d4cf"
  }], {});
  workbox.cleanupOutdatedCaches();
  workbox.registerRoute(new workbox.NavigationRoute(workbox.createHandlerBoundToURL("index.html"), {
    denylist: [/^\/api\//, /^\/ws/, /^\/assets\//]
  }));
  workbox.registerRoute(/^https:\/\/fonts\.googleapis\.com\/.*/i, new workbox.CacheFirst({
    "cacheName": "google-fonts-cache",
    plugins: [new workbox.ExpirationPlugin({
      maxEntries: 10,
      maxAgeSeconds: 31536000
    }), new workbox.CacheableResponsePlugin({
      statuses: [0, 200]
    })]
  }), 'GET');
  workbox.registerRoute(/^https:\/\/fonts\.gstatic\.com\/.*/i, new workbox.CacheFirst({
    "cacheName": "gstatic-fonts-cache",
    plugins: [new workbox.ExpirationPlugin({
      maxEntries: 10,
      maxAgeSeconds: 31536000
    }), new workbox.CacheableResponsePlugin({
      statuses: [0, 200]
    })]
  }), 'GET');

}));
