# 3 电流闭环

把前面的变换串起来，就得到 FOC 的电流环：

![电流环框图](img/current-loop.svg '电流环：实线为电压和电流，虚线为转子电角度')

每个 PWM 周期执行一次，顺序是：

1. 采样 $i_a$、$i_b$，读取电角度 $\theta$。
2. 依次做克拉克变换和帕克变换，得到 $i_d$、$i_q$。
3. 两个 PI 调节器分别让 $i_d$、$i_q$ 跟踪给定值，输出 $u_d$、$u_q$。
4. 做帕克逆变换得到 $u_\alpha$、$u_\beta$，再由 SVPWM 生成三个半桥的占空比。

PI 是 PID 去掉 D 项后的形式，原理见 [6 PID 控制原理](pid.md)。

## PI 参数的初值

忽略 d、q 轴之间的耦合后，每个轴都可以看成电阻 $R$ 和电感 $L$ 串联，传递函数是 $\dfrac{1}{Ls + R}$。让 PI 的零点抵消这个极点，闭环就成为带宽 $\omega_c$ 的一阶系统：

$$
K_p = \omega_c L, \qquad K_i = \omega_c R
$$

$\omega_c$ 的单位是 rad/s，一般先取 PWM 角频率的 1/20 到 1/10，再根据实测的阶跃响应调整。

## 代码

```cpp
#include <algorithm>

class PI {
public:
    PI(float kp, float ki, float limit) : kp_(kp), ki_(ki), limit_(limit) {}

    float update(float error, float dt) {
        const float integral = integral_ + ki_ * error * dt;
        const float raw = kp_ * error + integral;
        const float out = std::clamp(raw, -limit_, limit_);
        // 抗积分饱和：输出已限幅且误差还在推向同一方向时，停止积分
        if (raw == out || raw * error < 0.0f) integral_ = integral;
        return out;
    }

private:
    float kp_, ki_, limit_;
    float integral_ = 0.0f;
};
```
