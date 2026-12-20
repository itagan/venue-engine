# 演出宿主数据示例

以下记录 Easy Events 的业务约定。Show、Binding、Stock、Order、Ticket 等由宿主定义，主包未导出这些类型。图中的价格、容量扣减与交易约束只适用于这个示例。接入自己的系统时参考[架构边界](./architecture)和[空间模型](/model)。

## 关系与标识

```mermaid
erDiagram
  PLAN ||--|{ AREA : contains
  AREA ||--o{ BLOCK : contains
  PLAN ||--|{ BAND : defines
  BLOCK ||--o{ PLACE : derives
  BAND ||--o{ PLACE : styles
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

ID 按不透明字符串处理。样例价位 ID 包含字符串 0。位置 ID 内含斜线，放入 JSON 正文。反转座号、移动和旋转保留身份。拆分和合并按物理位置迁移 seatIds，缺口和裁剪位置同样保留。复制或镜像创建的副本分配新命名空间。详见 [SDK 契约](/sdk)。改变行列拓扑可能让相同索引代表不同的物理位置，正式发布需检查占用位置差异。

## 票务配置

宿主层可保存 map 快照、show 配置以及可选 custom 标记。custom 标识独立编辑，用于同步前确认。金额字段建议在宿主层统一换算为最小货币单位（如分）。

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

## 场次组合售卖

可选 saleGroups 数组按场次存储名称 name、模式 mode 和成员位置 ID 列表 members。未配置时单座售卖。whole 仅整组，mixed 同时允许单座。成员不得跨组重复、使用站区或超过限购人数。购买整组按成员票价合计，沿用单座库存与限购人数，在一次锁座请求提交全部成员。没有独立整组折扣字段。旧客户端不得绕过 whole 模式拆单。
