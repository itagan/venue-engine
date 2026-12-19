# 数据字典与不变量

[开发手册](README.md) · [数据流](flows.md) · [传输模型](api/openapi.yaml)

## 关系与标识

```mermaid
erDiagram
  PLAN ||--|{ AREA : contains
  AREA ||--o{ BLOCK : contains
  PLAN ||--|{ BAND : defines
  BLOCK ||--o{ PLACE : derives
  BAND ||--o{ PLACE : prices
  BINDING ||--|| PLAN : snapshot
  BINDING ||--|| SHOW : config
  SHOW ||--o{ TICKET : offers
  BAND }o--o{ TICKET : links
  SHOW ||--|| STOCK : owns
  STOCK ||--o{ HOLD : reserves
  STOCK ||--o{ LOCK : locks
  STOCK ||--o{ ORDER : sells
```

这是对象关系图。Place 在运行时推导。图库图和各场副本可能有相同的 Plan.id，不能只用图 ID 定位交易。正式后端建议使用组织、场次和位置的组合键，订单另存下单时的座号与价格。

|概念|字段与用途|示例|
|---|---|---|
|图 / 区域|Plan.id 定位图库。Area.id 定位楼层或物理区域。数组位置 index 只适用于当前快照。|正厅与楼座可使用相同的排座号|
|排块 / 分区|Block.id 是块身份，section 为空时回落到 name。section 是显示与判重范围。|一个中区可以有多个排块|
|价位区|Band.id 关联颜色、票种及价格，与物理分区独立。|中区前四排贵宾席，其余标准席|
|指定座|覆盖键为零基 rowIndex-columnIndex，座位身份依次取 seatIds[key]、seatNamespace/key、历史 blockId/key。|b1/0-2 表示第一排第三个物理位置|
|站区|位置 ID 直接取 Block.id，按 qty 消耗容量。|floor1 可一次选三张|
|票种与场次|Show.id 隔离库存。复制场次会保留原图、块和票种 ID，另分配场次 ID。|不要假定 ticketId 在场次间唯一|

ID 按不透明字符串处理。样例价位 ID 包含字符串 0。位置 ID 内含斜线，放入 JSON 正文。反转座号、移动和旋转保留身份。拆分和合并按物理位置迁移 seatIds，缺口和裁剪位置同样保留。复制或镜像创建的副本分配新命名空间。详见 [SDK 契约](sdk.md)。改变行列拓扑可能让相同索引代表不同的物理位置，正式发布需检查占用位置差异。

## 布局与几何

来源为 [Plan](../packages/venue-model/src/index.ts) 和 [Block、Override 与 seats](../packages/venue-placement/src/base.ts)。Viewer 的只读数据见 [VenueDocument](sdk.md)。下表按用途分组，完整必填与选填定义见 [OpenAPI](api/openapi.yaml) 的 components.schemas。

|对象|字段|含义|
|---|---|---|
|Plan|version、metersPerUnit、areas、bands|version 固定 1 表示数据格式。比例为每画布单位的米数。区域与价位区数组保存排序。|
|Area / Band|id、name、elevation、blocks / id、name、color|区域标高单位米。颜色仅用于展示，关联使用 ID。|
|Block|kind、name、section、band|rows 排块，table 桌位，standing 站区，stage 场地物体，text 标签，boundary 分区边界。只有排块、桌位和站区产生库存。|
|平面|x、y、w、h、rotation、mirrored|图内世界坐标，横向右、纵向下。尺寸为画布单位，旋转为度。world 将座位局部坐标旋转平移，镜像由局部生成阶段处理。|
|排布|rows、cols、gap、step、curve、extra、layout、fanAngle|排数、首排座数、座距、排距、弧深、逐排增座、排布方式、扇形角度。旧图缺 layout 时按 curve 回落。|
|体育场|ellipse、stadiumId|ellipse.a/b 为半轴，start/end 为弧度。沿法线外扩，按弧长排座。跑道由直道和弯道块组合，不能仅靠 layout 判定整个体育场类型。|
|编号|rowMode、letters、start、first、reverse、numbering、aisles|排号模式、旧字母开关、起始排、起始座、反向、座号规则、过道切点。过道以逗号分隔，扇形和椭圆按首排比例映射。|
|中心分列|numbering|中心奇偶固定从 1 开始。以局部列索引 i（从 0 起，反向时先镜像）减去列数除以 2 向下取整，得到 d。d 小于 0 时座号为 −2d，否则为 2d+1。first 保留供切换规则时恢复。历史值「中分」继续使用原偏移算法，不自动改写。|
|逐区流水|numbering、first|每个排块写入「跨排」，first 为批量起始值加前序排块全部物理位置数。移除和裁剪占号，过道不占号。编排是一次性操作，不保存分组关系。|
|分区同排接续|rowOffsets?: number[]|连续编号时每排起始值为 first 加 rowOffsets[行索引]，缺省偏移为 0。偏移量是此前排块该排总列数减去此前排块首排总列数。反向只改变本排计数方向，移除座保留原序号。|
|拆分形状|Block.rowWidths、Override.fit|rowWidths 保存拆分时各排物理列数。后排以当前 cols 加相对首排的增量计数。fit.x、fit.y、fit.angle 是相对新排块基础网格的局部校正量，角度用度，aisleBefore 可修正比例取整后的过道。|
|手动偏移|Override.offset|x、y 使用块内未镜像坐标。展开时先加形状校正和手动偏移，再镜像、旋转和平移。恢复原位只移除 offset。|
|多点曲线|Block.path|单排局部坐标点列。Catmull–Rom 插值，按累计弧长采样 cols 座，再应用单座偏移、镜像和平面旋转。gap 为创建时的目标座距。|
|联动填充|Block.boundaryId|同一区域内指向一个边界。保留网格块 ID 和仍在行列范围内的座位属性，重新计算 excluded。缩小后超出行列范围的属性丢弃，可撤销。删除边界保留排块，复制区域重映射引用。|
|填充裁剪|Override.excluded|为 true 时该位置不生成库存，恢复手动删座不会恢复裁剪掉的网格点。座号保留网格索引。|
|其他图元|tableShape、polygon、capacity、objectType、fontSize、color|桌形、归一化多边形顶点、站区容量、物体类别、文字字号和颜色。多边形按宽高展开。|
|三维扩展|z、rise、height、pitch、roll、modelUrl|块相对标高、逐排抬升、厚度、俯仰、滚转和模型地址。座位绝对高度为区域标高加 z 加行索引乘 rise，单位米。渲染器目前为二维。|
|局部覆盖|rowBands、overrides|行索引映射和座位键映射。Override 可含 band、removed、accessible、companion、note、rowLabel。|

**展开顺序**　对 rows 和 table 调用 seats。先用 rowCount 确定每排规划座数，再按行列产生键，跳过 removed，计算展示编号、位置与朝向。单座 band 优先于 rowBands，最后回落 Block.band。整排刷区清理该排单座价位覆盖，整块刷区清理所有行和单座价位覆盖。计算可见容量用 seats 长度，不能用 rows × cols，capacity(block) 也未扣除删座。

**校验边界**　[validate](../packages/venue-core/src/validate.ts) 检查图名、区域及价位区重名和同区域内分区排座号冲突。正式服务还需验证 ID 唯一性、价位引用、数值范围、特殊座位互斥、几何合法性和展开后总量上限。不要将本地校验当成服务端信任边界。

## 票务配置

[Binding](../apps/pc/src/tickets/stock.ts) 保存 map 快照、show 配置以及可选 custom 标记。custom 标识独立编辑，用于同步前确认。[Show](../apps/pc/src/tickets/sales.ts) 的本地金额以元存储，totalCents 返回分。

|字段|行为|
|---|---|
|limit / preventSingles|整单张数上限含站区，可空或 1–100。防孤座默认未开启。|
|allowMove / startsAt|自助换座开关、浏览器当地日期时间字符串。缺少时间时本地不检查截止。|
|tickets[]|id、name、price、description、perOrder、quota。perOrder 是单笔限制，quota 是本场跨价位额外总量，空值表示不限。|
|links|两层字典，外键为 bandId，内键为 ticketId。同一个座位可选择多个票种之一。|
|extra|可选单个附加项 name、price，数量 0–99，不占座。|
|office|存在表示启用。only 缺省为所有票种。start 含边界，end 不含。discount、override 控制优惠和整单改价，instructions 为员工说明。|

```json
{"links":{"vip":{"adult":128,"student":null,"child":0},"economy":{}}}
```

vip 成人每张 128 元，学生取票种原价，儿童免费。economy 没有关联。判断关联使用 Object.hasOwn，继承用空值合并运算符。不能使用真假值判断免费票。传输示例对应 adult 为 12800 分。

## 运行时与持久化

|对象|本地结构与约束|
|---|---|
|Place|inventory 从场次副本生成。id、block、index、area、section、label、band、note、accessible、companion、standing、capacity、row、col、aisle、distance。站区 distance 为 Infinity，不能直接序列化成交易请求。|
|Item|前端购物车含 place 对象、ticket ID 和 qty。持久化交易行只保留 id、ticket、qty。每个指定座总量最多 1，同站区可分票种多行。|
|Stock.holds|以位置 ID 为键。reason 允许空字符串，at 为毫秒时间戳。仅指定座，运营释放前持续占用。|
|Stock.locks|以核单返回的 lockId 为键。expires 为毫秒时间戳，items 为交易行数组，channel 为新锁的渠道。旧记录无需迁移，仍按到期时间释放。锁 ID 与订单 ID 独立。|
|Stock.orders|以独立订单 ID 为键。items、at、cents、guest 及可选 extra、counter。counter 含 method、discount 和可空 override。已售唯一标识从订单推导。|
|usage|seats 和 tickets 是数量 Map，sold 是位置至订单的索引。站区可有多单，不能用 sold 的单个值列全站区订单。|

本地订单没有逐行单价快照、付款凭证或真实用户 ID。正式接口新增单位价格、座位标签、配置版本和订单版本。历史票据应使用订单快照，不能按最新票价重新计算。

### 会务只读投影

会务 v2 的西北地面原点、米制 XZ 平面保持不变，roomId 映射为楼层，rotationY 弧度转为负角度。锚点随实体旋转和平移后成为世界坐标，seatId 独立于编号。宿主传入的 available、assigned、locked、disabled 映射为 styleId，未传时回退到锚点锁。房间与特征用边界表示，设备无席位。VenueEntity.appearance.parts 可选，每项用局部中心 x、z 和正值 width、depth 描述米制桌面矩形，跟随实体旋转。省略时沿用原有整桌绘制。此扩展只用于 VenueDocument，演出 Plan 和 HTTP 契约保持不变。

## 场次组合售卖

可选 saleGroups 数组按场次存储名称 name、模式 mode 和成员位置 ID 列表 members。未配置时单座售卖。whole 仅整组，mixed 同时允许单座。成员不得跨组重复、使用站区或超过限购人数。购买整组按成员票价合计，沿用单座库存与限购人数，在一次锁座请求提交全部成员。没有独立整组折扣字段。旧客户端不得绕过 whole 模式拆单。
