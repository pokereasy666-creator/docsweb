# 5 开环速度控制

**不管转子在哪里，让定子磁场按目标转速自己转，转子靠磁力跟着走。**它不需要编码器，也不需要采样电流，适合用来让电机第一次转起来。

![开环速度控制框图](img/open-loop.svg '开环速度控制：θ 由程序累加得到，没有任何反馈')

## 过程

每个控制周期做三件事，间隔记为 $\Delta t$，极对数记为 $p$：

1. 按目标转速累加电角度：$\theta \leftarrow \theta + p\,\omega_m^*\,\Delta t$。
2. 取 $u_d = 0$，$u_q$ 为固定值。
3. 做帕克逆变换，再由 SVPWM 输出到电机。

这里的 $\theta$ 是程序假想的角度，不是转子的真实角度。这是它与 FOC 的根本区别。

## 转子落后多少由负载决定

FOC 主动把夹角控制在 90°，开环则做不到。负载越大，转子落后磁场越多，直到产生的转矩与负载平衡：

| 负载（占最大转矩的比例） | 转子落后磁场（电角度） |
| --- | --- |
| 0% | 约 0° |
| 50% | 30° |
| 100% | 90° |
| 超过 100% | 跟不上，失步 |

## 缺点

- **发热大，效率低。**程序里写的是 $u_q$，但它对应的是假想的 q 轴。轻载时转子几乎与磁场对齐，电流大部分落在真实的 d 轴上，不产生转矩。
- **会失步。**负载过大或加速过快时转子会跟丢，而控制器不知道。
- **高速时电压不够。**反电动势随转速升高，$u_q$ 固定时电流会下降，更容易失步。需要让电压随转速一起提高，也就是 V/f 控制。

> [!WARNING]
> 开环时电流不受控制。电机停住或低速时几乎没有反电动势，电流约为 $u_q / R$，电阻小的电机很容易过流发热。先用很小的 $u_q$ 试，再逐步增大。

## 适用场合

- 检查接线、驱动电路和 SVPWM 是否正常。
- 验证极对数：给定转速转一圈的时间与实际不符，说明极对数填错了。
- 校准编码器的方向和零点。
- 无传感器电机的启动阶段，此时反电动势太小，观测器还不能工作。

## 代码

```cpp
#include <cmath>

// 复用 2.3 节的 AlphaBeta、Dq 和 inversePark
class OpenLoopVelocity {
public:
    OpenLoopVelocity(int polePairs, float uq) : polePairs_(polePairs), uq_(uq) {}

    // targetSpeed：机械角速度，rad/s；dt：控制周期，s
    AlphaBeta update(float targetSpeed, float dt) {
        constexpr float TWO_PI = 6.28318531f;
        // 限制在 [-π, π]，避免角度越加越大后浮点精度下降
        theta_ = std::remainder(theta_ + polePairs_ * targetSpeed * dt, TWO_PI);
        return inversePark({0.0f, uq_}, theta_);
    }

private:
    int polePairs_;
    float uq_;
    float theta_ = 0.0f;  // 假想的电角度，rad
};
```
