# 7 闭环位置控制

**用编码器测出转子位置，离目标越远出力越大，到了就不出力，过头就反向出力。**效果像一根弹簧：用手把转子拧开，松手后它会弹回目标位置。

![闭环位置控制框图](img/position-loop.svg '简化的位置闭环：实测角度既用来计算误差，也用来做帕克逆变换')

## 过程

以比例控制为例，$\theta_m^*$ 是目标位置，$\theta_m$ 是实测的机械角度：

$$
u_q = K_p\,(\theta_m^* - \theta_m)
$$

取 $K_p = 0.1$ V/度，输出限幅 6 V：

| 误差 | $u_q$ | 表现 |
| --- | --- | --- |
| 90° | 6 V（算出 9 V，被限幅） | 全力转向目标 |
| 30° | 3 V | 出力减小 |
| 0° | 0 V | 不出力 |
| −5° | −0.5 V | 反向拉回 |

$K_p$ 怎么确定见 [7.1 Kp 的计算与整定](position-kp.md)。

> [!IMPORTANT]
> 实测角度用在两处，不要混淆。计算位置误差用**机械角度**；做帕克逆变换用**电角度**，即 $\theta = p\,\theta_m$ 再减去零点偏移。

## 加上 D 和 I

只有 P 时，转子会冲过目标来回振荡；有持续负载时，还会停在偏离目标的位置。前者靠 D 解决，后者靠 I 解决，原理见 [6 PID 控制原理](pid.md)。

## 代码

```cpp
#include <algorithm>

struct PositionConfig {
    float kp;          // V/rad
    float kd;          // V·s/rad
    float limit;       // u_q 限幅，V
    int   polePairs;
    float zeroOffset;  // 零点偏移，电角度，rad
};

// mechAngle：累计的机械角度，rad；speed：滤波后的机械角速度，rad/s
AlphaBeta positionStep(float target, float mechAngle, float speed,
                       const PositionConfig& c) {
    const float error = target - mechAngle;
    const float uq = std::clamp(c.kp * error - c.kd * speed, -c.limit, c.limit);
    const float theta = mechAngle * c.polePairs - c.zeroOffset;
    return inversePark({0.0f, uq}, theta);
}
```

`mechAngle` 要用跨圈累计的角度。编码器读数每圈会从 360° 跳回 0°，直接使用会让误差突变，电机猛转一圈。

## 简化版的局限

这里用 $u_q$ 近似代表转矩，没有采样电流，所以只用到帕克**逆**变换。它有三个限制：

- 转速升高后反电动势变大，$u_q$ 不再能代表转矩。
- 不能指定途中的转速。
- 不能限制电流，堵转时容易过流。

要求更高时，改用 [8 三环串级控制](cascade.md)。

## 与开环速度控制的区别

| | 开环速度控制 | 闭环位置控制 |
| --- | --- | --- |
| $\theta$ 的来源 | 程序累加 | 编码器实测 |
| $u_q$ | 固定值 | 由误差决定 |
| 磁场与转子的夹角 | 由负载决定 | 由控制器保持约 90° |
| 负载过大时 | 失步，控制器不知道 | 停在偏离目标处，持续出力 |
| 需要编码器 | 不需要 | 需要 |

## 上电就猛转或锁死

先不要调 PID，根据现象检查：

| 现象 | 优先检查 | 原因 |
| --- | --- | --- |
| 卡在某个位置，推开又弹回，但不是目标位置 | 编码器方向与电机相序是否一致 | 转子往前转，算出的电角度却往后退，磁场不能保持领先 |
| 朝一个方向一直转，离目标越来越远 | 误差的正负号；零点偏移是否相差超过 90° | 负反馈变成了正反馈 |
| 能到目标，但力矩小、发热大 | 零点偏移是否准确 | $u_q$ 有一部分落在 d 轴上 |
| 转过一定角度后卡住 | 极对数是否正确 | 电角度的误差随转动不断累积 |

> [!CAUTION]
> 首次闭环时把 $u_q$ 的限幅设小，固定好电机，并随时准备断电。
