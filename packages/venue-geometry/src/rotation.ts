/**
 * 原型与正式会场共用的纯旋转数学，不引用场景命令、权限或持久化。
 * 角度用弧度，正方向沿既有Y轴约定；输出保留原型的0.1度交互精度。
 */
export type RotationPoint = Readonly<{ x: number; z: number }>;

/**
 * 将角度归一到[-π,π)，再按0.1度取整，保持原型的显示与命令口径。
 */
export function normalizeAngle(angle: number) {
  /*
   * 双重取模处理负数；角度取整不改变物品中心或任何稳定身份。
   */
  const value =
    ((((angle + Math.PI) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) -
    Math.PI;
  return ((Math.round(((value * 180) / Math.PI) * 10) / 10) * Math.PI) / 180;
}

/**
 * 将目标绝对角度吸附到最近步进，Shift按下/松开只影响当前投影。
 */
export function quantizeRotation(angle: number, stepDegrees: number) {
  /*
   * 步长先转为弧度，调用者固定传入15度，不累加历史采样误差。
   */
  const step = (stepDegrees * Math.PI) / 180;
  return Math.round(angle / step) * step;
}

/**
 * 按手势起点和当前指针围绕物品中心的夹角计算目标朝向。
 * 房间Z朝下，SVG旋转与业务Y轴反向，因此减去当前指针角度。
 */
export function pointerRotation(
  pose: RotationPoint & { rotationY: number },
  from: RotationPoint,
  to: RotationPoint,
  snap = false,
) {
  /*
   * 从冻结的原始角度求总变化，不把上一帧结果作为下一帧输入。
   */
  const angle = normalizeAngle(
    pose.rotationY -
      Math.atan2(to.z - pose.z, to.x - pose.x) +
      Math.atan2(from.z - pose.z, from.x - pose.x),
  );
  return snap ? normalizeAngle(quantizeRotation(angle, 15)) : angle;
}

/**
 * 平面顺时针角度（度，VenueDocument 约定）转换为右手系 Y 轴向上偏航角（弧度）。
 */
export function clockwiseDegToYawRad(degrees: number) {
  return normalizeAngle((-degrees * Math.PI) / 180);
}

/**
 * 右手系 Y 轴向上偏航角（弧度）转换为平面顺时针角度（度，保留 0.1° 精度）。
 */
export function yawRadToClockwiseDeg(yawRad: number) {
  const deg = Math.round(((-yawRad * 180) / Math.PI) * 10) / 10;
  return Object.is(deg, -0) ? 0 : deg;
}
