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
define(['./workbox-43e44e5a'], (function (workbox) { 'use strict';

  self.skipWaiting();
  workbox.clientsClaim();
  /**
   * The precacheAndRoute() method efficiently caches and responds to
   * requests for URLs in the manifest.
   * See https://goo.gl/S9QRab
   */
  workbox.precacheAndRoute([{
    "url": "pwa-maskable-512x512.png",
    "revision": "3ca23ad1136581fe805ae7ad6e1a2ac9"
  }, {
    "url": "pwa-512x512.png",
    "revision": "aae8c4bb357dc6a6c4760bfae65bc2cf"
  }, {
    "url": "pwa-192x192.png",
    "revision": "7b97faeed1f4f48f12327140dacb9483"
  }, {
    "url": "index.html",
    "revision": "8910b6d150f177105f9709ac96f29fd8"
  }, {
    "url": "icon.svg",
    "revision": "768a6ea57f9b8bcd65b58866d5d9e793"
  }, {
    "url": "apple-touch-icon.png",
    "revision": "cf6ce75ca0c8ae36af598b0d7f270370"
  }, {
    "url": "assets/workbox-window.prod.es5-Bd17z0YL.js",
    "revision": null
  }, {
    "url": "assets/web-Dpl-Qm58.js",
    "revision": null
  }, {
    "url": "assets/web-BNt3jrVO.js",
    "revision": null
  }, {
    "url": "assets/sovereign_pakistan_hero_182601-CxlXFZ4K.jpg",
    "revision": null
  }, {
    "url": "assets/purify.es-Dqk5qvad.js",
    "revision": null
  }, {
    "url": "assets/index.es-d2qXLVxN.js",
    "revision": null
  }, {
    "url": "assets/index-BEgkkr7x.js",
    "revision": null
  }, {
    "url": "assets/index-9Guh7XuX.css",
    "revision": null
  }, {
    "url": "assets/html2canvas-CTuUuUGt.js",
    "revision": null
  }, {
    "url": "assets/hero_mobility_pakistan_1794584048013-D19hO6GS.jpg",
    "revision": null
  }, {
    "url": "assets/fleet_sedan_1794584048087-D4tYQOoD.jpg",
    "revision": null
  }, {
    "url": "assets/fleet_premium_1794584050155-BSG-mcUg.jpg",
    "revision": null
  }, {
    "url": "assets/fleet_economy_1794584047757-D4Oxvli2.jpg",
    "revision": null
  }, {
    "url": "assets/fleet_comfort_1794584048991-Bg-mm4ok.jpg",
    "revision": null
  }, {
    "url": "assets/aistudio/pmg_3_88102afb.png",
    "revision": null
  }, {
    "url": "assets/aistudio/Screenshot_20261130-163519_04076574.jpg",
    "revision": null
  }, {
    "url": "assets/aistudio/Screenshot_20261130-163457_e2d9f798.jpg",
    "revision": null
  }, {
    "url": "assets/aistudio/Screenshot_20261130-080832_bad47f6e.jpg",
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
    "revision": "cf6ce75ca0c8ae36af598b0d7f270370"
  }, {
    "url": "icon.svg",
    "revision": "768a6ea57f9b8bcd65b58866d5d9e793"
  }, {
    "url": "pwa-192x192.png",
    "revision": "7b97faeed1f4f48f12327140dacb9483"
  }, {
    "url": "pwa-512x512.png",
    "revision": "aae8c4bb357dc6a6c4760bfae65bc2cf"
  }, {
    "url": "pwa-maskable-512x512.png",
    "revision": "3ca23ad1136581fe805ae7ad6e1a2ac9"
  }, {
    "url": "manifest.webmanifest",
    "revision": "79f56ce88512056c1b428af392c08563"
  }], {});
  workbox.cleanupOutdatedCaches();
  workbox.registerRoute(new workbox.NavigationRoute(workbox.createHandlerBoundToURL("index.html"), {
    denylist: [/^\/api\//, /^\/ws/, /^\/assets\//]
  }));
  workbox.registerRoute(/^\/api\/.*/i, new workbox.NetworkOnly(), 'GET');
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
