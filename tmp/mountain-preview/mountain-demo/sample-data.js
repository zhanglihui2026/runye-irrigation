/* 本文件由 terrain/ 两份样例 JSON 生成，手改无效——与源 JSON 的逐字节/深度一致由
 * tests/mountain_demo_page.test.cjs 的漂移锁保证。内嵌是为了 file:// 直开也能导入样本（无 fetch）。
 * 来源：terrain/mountain-zone-sample-g3.json + terrain/mountain-basemap-sample-survey.json
 */
(function (root) {
  root.MOUNTAIN_DEMO_SAMPLES = {
    zoneSample: {
  "schema": "runye-mountain-zone-sample",
  "version": "g3-8zones/1",
  "note": "全部由 mountain-zone-geometry 的 splitCommit 递归切出，不是手算坐标。tests/mountain_zone_g3_sample.test.cjs 用同一套切割配方重跑并 deepEqual 比对，样本与算法不可能各走一边。",
  "site": { "outer": [[0, 0], [300, 0], [300, 200], [0, 200]], "holes": [] },
  "zones": [
    {
      "id": "z-01",
      "name": "西坡一",
      "polygon": { "outer": [[123.73795443493594, 200], [0, 200], [0, 113.40833882125415], [92.44556192439592, 103.69191873148476]], "holes": [] },
      "targetAreaM2": 9961,
      "locked": false,
      "valveId": null,
      "status": "geometry-valid"
    },
    {
      "id": "z-02",
      "name": "西坡二",
      "polygon": { "outer": [[154.65054428923713, 97.15391163031323], [167.27845609029043, 200], [123.73795443493594, 200], [92.44556192439592, 103.69191873148476]], "holes": [] },
      "targetAreaM2": 5337,
      "locked": false,
      "valveId": null,
      "status": "geometry-valid"
    },
    {
      "id": "z-03",
      "name": "西坡三",
      "polygon": { "outer": [[0, 0], [31.988192136178768, 0], [62.62025119526112, 106.82668520723166], [0, 113.40833882125415]], "holes": [] },
      "targetAreaM2": 5259,
      "locked": false,
      "valveId": null,
      "status": "geometry-valid"
    },
    {
      "id": "z-04",
      "name": "西坡四",
      "polygon": { "outer": [[31.988192136178768, 0], [142.72154390970954, 0], [154.65054428923713, 97.15391163031323], [62.62025119526112, 106.82668520723166]], "holes": [] },
      "targetAreaM2": 10443,
      "locked": false,
      "valveId": null,
      "status": "geometry-valid"
    },
    {
      "id": "z-05",
      "name": "东坡一",
      "polygon": { "outer": [[300, 181.45751437435018], [300, 200], [167.27845609029043, 200], [153.92852297275357, 91.27351990048871], [260.7307025327051, 104.3871786212305]], "holes": [] },
      "targetAreaM2": 12428,
      "locked": false,
      "valveId": null,
      "status": "geometry-valid"
    },
    {
      "id": "z-06",
      "name": "东坡二",
      "polygon": { "outer": [[300, 109.20884206771784], [300, 181.45751437435018], [260.7307025327051, 104.3871786212305]], "holes": [] },
      "targetAreaM2": 1419,
      "locked": false,
      "valveId": null,
      "status": "geometry-valid"
    },
    {
      "id": "z-07",
      "name": "东坡三",
      "polygon": { "outer": [[198.8429536293422, 0], [300, 0], [300, 109.20884206771784], [218.11670154088642, 99.15483722113412]], "holes": [] },
      "targetAreaM2": 9486,
      "locked": false,
      "valveId": null,
      "status": "geometry-valid"
    },
    {
      "id": "z-08",
      "name": "东坡四",
      "polygon": { "outer": [[142.72154390970954, 0], [198.8429536293422, 0], [218.11670154088642, 99.15483722113412], [153.92852297275357, 91.27351990048871]], "holes": [] },
      "targetAreaM2": 5668,
      "locked": false,
      "valveId": null,
      "status": "geometry-valid"
    }
  ],
  "totals": {
    "siteAreaM2": 60000,
    "assignedAreaM2": 60000,
    "unassignedAreaM2": 0,
    "areaMu": 90,
    "zoneCount": 8
  }
},
    survey: {
  "schema": "runye-mountain-plan",
  "version": "0.1",
  "projectId": "sample-project-survey",
  "plotId": "sample-plot-survey",
  "revision": 0,
  "status": "draft",
  "frame": {
    "id": "frame-epsg4525-nankun",
    "units": "m",
    "sourceCrs": "EPSG:4525",
    "localToSource": [
      0.9996119230641769,
      0.00862653550476982,
      -0.00862653550476982,
      0.9996119230641769,
      37499200.0365,
      2026400.0559999992
    ],
    "engineeringEligible": true
  },
  "basemap": {
    "kind": "calibrated-image",
    "sourceId": "asset-ortho-2026-11",
    "crs": "EPSG:4525",
    "calibration": {
      "status": "calibrated",
      "method": "similarity",
      "controlPoints": 4,
      "rmsMeters": 0,
      "maxMeters": 0,
      "imageToLocal": [
        0.25,
        0,
        0,
        -0.25,
        2,
        3
      ]
    }
  },
  "site": {
    "boundary": {
      "outer": [
        [
          0,
          0
        ],
        [
          300,
          0
        ],
        [
          300,
          200
        ],
        [
          0,
          200
        ]
      ],
      "holes": []
    },
    "features": [
      {
        "id": "road-ring",
        "kind": "road",
        "kindLabel": null,
        "geometry": {
          "type": "polyline",
          "vertices": [
            [
              0,
              100
            ],
            [
              120,
              104
            ],
            [
              200,
              98
            ],
            [
              300,
              102
            ]
          ]
        },
        "source": {
          "kind": "survey",
          "ref": "RTK-2026-11-04"
        },
        "locked": true,
        "excludeFromIrrigation": false
      },
      {
        "id": "creek-01",
        "kind": "water",
        "kindLabel": null,
        "geometry": {
          "type": "polygon",
          "outer": [
            [
              210,
              20
            ],
            [
              250,
              20
            ],
            [
              246,
              60
            ],
            [
              206,
              60
            ]
          ],
          "holes": []
        },
        "source": {
          "kind": "online-map",
          "ref": "tile-19-303"
        },
        "locked": true,
        "excludeFromIrrigation": true
      },
      {
        "id": "pump-house",
        "kind": "building",
        "kindLabel": null,
        "geometry": {
          "type": "polygon",
          "outer": [
            [
              30,
              150
            ],
            [
              42,
              150
            ],
            [
              42,
              162
            ],
            [
              30,
              162
            ]
          ],
          "holes": []
        },
        "source": {
          "kind": "image",
          "ref": "asset-ortho-2026-11"
        },
        "locked": false,
        "excludeFromIrrigation": true
      }
    ]
  },
  "zones": [],
  "devices": [],
  "network": {
    "nodes": [],
    "segments": [],
    "zoneInlets": []
  },
  "operation": {
    "groups": [],
    "agronomy": null,
    "designLimits": null
  },
  "drawing": {
    "annotations": [],
    "visibleLayers": []
  }
}
  };
})(typeof window !== 'undefined' ? window : globalThis);
