# 7.1 Kp 的计算与整定

$K_p$ 决定“误差有多大时出多大的力”。它没有通用值，可以先估算或计算出初值，再通过实验调整。

## 先分清是哪个环

不同环的 $K_p$ 不是同一个量，单位也不同，不能互相套用：

| 环 | $K_p$ 的单位 | 初值 |
| --- | --- | --- |
| 简化位置环（直接输出 $u_q$） | V/rad | 见下文 |
| [串级](cascade.md)的位置环（输出目标转速） | 1/s | $K_p = \omega_p$ |
| 速度环（输出 $i_q^*$） | A·s/rad | $K_p = J\omega_s / K_t$ |
| [电流环](current-loop.md) | V/A | $K_p = \omega_c L$ |

其中 $\omega_p$、$\omega_s$、$\omega_c$ 是各环期望的带宽，单位 rad/s；$J$ 是转动惯量；$K_t$ 是转矩常数。

下面都针对简化位置环。

## 方法一：按限幅估算

先决定误差多大时要全力输出：

$$
K_p = \frac{\text{电压限幅}}{\text{全力输出对应的误差}}
$$

例如限幅 6 V，希望误差达到 60° 时全力输出，则 $K_p = 6 / 60 = 0.1$ V/度。

> [!WARNING]
> 注意角度单位。代码里的角度如果是弧度，0.1 V/度要换算成 $0.1 \times 57.3 \approx 5.7$ V/rad，漏掉换算会相差 57 倍。

## 方法二：实验整定

1. 令 $K_i = K_d = 0$，从很小的 $K_p$ 开始。
2. 逐步增大 $K_p$，直到电机在目标附近持续振荡。
3. 把 $K_p$ 降到此时的一半左右。
4. 增大 $K_d$，直到超调基本消失。$K_d$ 过大会放大测速噪声，电机会发出啸叫。
5. 如果带负载时仍停不到目标，再加少量 $K_i$。

$K_p$ 太小，电机无力，还可能因为静摩擦停在半路；太大则会振荡、啸叫、发热。

## 方法三：按电机参数计算

忽略电感，并取 $u_q = K_p(\theta_m^* - \theta_m) - K_d\,\omega_m$，电流和运动方程是：

$$
i_q = \frac{u_q - K_e\,\omega_m}{R}, \qquad J\frac{\mathrm{d}\omega_m}{\mathrm{d}t} = K_t\,i_q
$$

其中 $R$ 是相电阻，$K_e$ 是反电动势常数。两式合并，得到一个标准的二阶系统：

$$
\ddot\theta_m + \frac{K_t(K_e + K_d)}{JR}\,\dot\theta_m + \frac{K_t K_p}{JR}\,\theta_m = \frac{K_t K_p}{JR}\,\theta_m^*
$$

指定期望的自然频率 $\omega_n$ 和阻尼比 $\zeta$，对比系数即可解出：

$$
K_p = \frac{\omega_n^2\,J R}{K_t}, \qquad K_d = \frac{2\zeta\omega_n\,J R}{K_t} - K_e
$$

使用等幅值变换时，$K_t = \tfrac{3}{2}p\,\psi_f$，$K_e = p\,\psi_f$，所以 $K_e = \tfrac{2}{3}K_t$。

### 算例

假设 $J = 2\times10^{-5}$ kg·m²，$R = 5$ Ω，$K_t = 0.05$ N·m/A，则 $K_e = 0.033$ V·s/rad。取 $\omega_n = 50$ rad/s，$\zeta = 0.8$：

$$
\begin{aligned}
K_p &= \frac{50^2 \times 2\times10^{-5} \times 5}{0.05} = 5\ \text{V/rad} \approx 0.087\ \text{V/度} \\[8pt]
K_d &= \frac{2 \times 0.8 \times 50 \times 2\times10^{-5} \times 5}{0.05} - 0.033 \approx 0.127\ \text{V·s/rad}
\end{aligned}
$$

如果不加 $K_d$，只靠反电动势提供阻尼，$\zeta$ 只有约 0.17。两种情况的仿真结果如下：

![有无 D 项时的位置响应](img/kp-response.svg '按算例参数仿真，目标 10°，Kp = 5 V/rad，限幅 6 V')

这组参数也能估算负载造成的偏差。没有积分项时，稳态误差为：

$$
\Delta\theta_m = \frac{T_L R}{K_t K_p}
$$

$T_L = 0.01$ N·m 时，误差是 0.2 rad，约 11.5°。增大 $K_p$ 能减小它，但不能消除，要消除就得加 $K_i$。

> [!NOTE]
> 模型没有考虑摩擦、控制延迟和负载的惯量，结果只能作为初值，之后仍要按方法二微调。负载惯量不可忽略时，$J$ 要用电机与负载折算后的总惯量。
