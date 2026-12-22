/* [v1281] 管径档位 + 默认价目表 —— 全站共享常量的唯一出处。
 *
 * 为什么要有这个模块：这两个常量原先分别定义在 mod/inline-09.js（CAL_SERIES）
 * 和 mod/material-table.js（TL_PIPE_PRICE_DEF），都是主页专用脚本。多地形规划页
 * 要装载主页总设置模块（mod/inline-28.js，其 SERIES/PDEF 顶层引用这两个常量），
 * 但绝不能为两个常量加载 8000+ 行的水力引擎或整套材料表模块——因此把「数据的
 * 唯一出处」迁到这里（仍是全局唯一一份，锁定契约 ci_check_static ③a/③b 只认
 * 「定义恰好 1 处」），原两个文件改为引用本模块提供的全局。
 *
 * 加载顺序铁律：必须先于 mod/material-table.js 与 mod/inline-09.js（两者 load-time
 * 就引用这两个全局）；契约登记在 ci_check_static.cjs scriptOrderRules。
 * 消费方：inline-09（手动改径菜单/单价表）、inline-27（改径菜单）、inline-28（设置页）、
 * material-table（tlPipePriceByOd）、terrain/index.html（总设置装载，见 v1281）。
 */

/* ① CAL_SERIES：手动改径菜单 + 单价表的档位，= 水力 18 档 + 用户点名的非标 Ø220。
   契约：_p1/_verify_series_contract.cjs（CAL_SERIES ⊇ PE_OD_SERIES 且恰多 Ø220；
   PE_OD_SERIES 是水力 18 档、无 220，不能直接拿来当价目键集）。 */
const CAL_SERIES = [50, 63, 75, 90, 110, 125, 140, 160, 180, 200, 220, 225, 250, 280, 315, 355, 400, 450, 500];

/* ② TL_PIPE_PRICE_DEF：19 档默认价目表（元/m）。层次：runye_tlEconPrices（用户在
   设置页/经济面板改的价，覆盖层，core/economic-settings-store.js）> 本表（默认值）。
   原 v184 收敛口径的「锁定抽验」由 ci_check_static ③b + tests/v1280* 承接。 */
var TL_PIPE_PRICE_DEF = { 50: 6, 63: 9, 75: 12, 90: 17, 110: 24, 125: 30, 140: 37, 160: 47, 180: 60,
  200: 73, 220: 88, 225: 92, 250: 113, 280: 141, 315: 178, 355: 225, 400: 286, 450: 362, 500: 447 };
