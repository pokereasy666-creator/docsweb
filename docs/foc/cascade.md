# 8 三环串级控制

**把位置环、速度环、电流环一层套一层，外环算出的结果就是内环的目标。**这样既能转到指定位置，又能限制途中的转速和电流。

![位置环、速度环、电流环串级](img/cascade.svg '三环串级：外环的输出是内环的目标')

| 环 | 比较什么 | 输出 | 常用形式 |
| --- | --- | --- | --- |
| 位置环 | 目标位置与实际位置 | 目标转速 $\omega_m^*$ | P |
| 速度环 | 目标转速与实际转速 | 目标电流 $i_q^*$ | PI |
| [电流环](current-loop.md) | 目标电流与实际电流 | 电压 $u_d$、$u_q$ | PI，d、q 轴各一个 |

它们都是 [PID](pid.md) 的简化形式。电流环调节的是电阻和电感串联的一阶对象，PI 已经够用；速度环的转速由角度差分得到，噪声大，很少加 D；位置环不需要 I 和 D，原因见 [8.2](loop-output.md)。

## 想控制什么，就用到哪一层

三个环不是三选一，而是由内向外逐层增加。电流环始终在最里层，因为无论控制什么，最后都要靠电流产生转矩：

| 控制目标 | 用到的环 | 典型场景 | 用手去拧电机时 |
| --- | --- | --- | --- |
| 出多大力 | 电流环 | 力反馈方向盘、可拖动的机械臂、张力控制 | 始终是一股恒定的力，松手后不会回到原位 |
| 转多快 | 速度环、电流环 | 风扇、水泵、传送带、主轴 | 越想让它慢下来，它出力越大 |
| 转到哪里 | 位置环、速度环、电流环 | 机械臂关节、云台、数控进给轴 | 像弹簧一样往回顶，松手后回到原位 |

以电动车类比：踩油门相当于电流环，定速巡航相当于加上速度环，自动泊车相当于再加上位置环。

> [!WARNING]
> 只用电流环时没有转速限制，空载会一直加速，要另外设置转速上限。

## 与坐标变换的关系

三个环是**控制器**，根据误差做决定。克拉克变换和帕克变换是**换算**，没有目标，也没有要调的参数。

![三个环与坐标变换的关系](img/loops-transforms.svg '只有电流环需要克拉克变换和帕克变换')

位置和转速本来就是普通的数，可以直接比较。电流采样得到的是三个不断变化的正弦量，不能与固定的目标比较，所以只有电流环需要变换：测量值经正变换进来，计算结果经逆变换出去。

设电角度 $\theta = 30°$，速度环要求 $i_q^* = 12$ A：

| 步骤 | 结果 |
| --- | --- |
| 采样三相电流 | −5 A、10 A、−5 A |
| 克拉克变换 | $i_\alpha = -5$ A，$i_\beta = 8.66$ A |
| 帕克变换 | $i_d = 0$，$i_q = 10$ A |
| 电流环比较 | 误差 2 A，增大 $u_q$ |
| 帕克逆变换和 SVPWM | 得到新的三相电压 |

三个环都要用到编码器的角度，但用法不同：位置环直接用机械角度，速度环用它的变化率，坐标变换用电角度。

## 内环必须比外环快

外环给出目标后，要等内环实现它，才能再给下一个。如果外环比内环还快，目标总在变，内环始终跟不上，系统就会振荡。带宽通常逐层相差 5 到 10 倍。

常见的执行频率如下，具体取决于处理器和电机：

| 环 | 执行频率 |
| --- | --- |
| 电流环 | 每秒 1 万到 2 万次，与 PWM 同步 |
| 速度环 | 每秒 1 千到几千次 |
| 位置环 | 每秒几百到 1 千次 |

调试时也从内到外：先电流环，再速度环，最后位置环。内环没调好，外环怎么调都不稳。

## 每一层都能限幅

- 位置环的输出上限决定**最高转速**。
- 速度环的输出上限决定**最大电流**。
- 电流环的输出上限决定**最大电压**。

## 只用一个环会怎样

速度环或位置环也可以单独使用，输出直接当作 $u_q$，省掉电流采样，克拉克变换和帕克变换也随之省去，只保留逆变换。[7 闭环位置控制](position-loop.md)就是这种做法，代价是：

| | 能做到 | 做不到 |
| --- | --- | --- |
| 只有速度环 | 实际转速跟随目标转速 | 不能指定停在哪个角度，不能限制电流 |
| 只有位置环 | 转到目标位置并停住 | 不能指定途中的转速，不能限制电流 |

限制不了电流时，堵转最危险。转子不转就没有反电动势，电流约为 $u_q / R$：$u_q = 6$ V、$R = 0.5$ Ω 时达到 12 A，小电机很快就会过热。所以没有电流环时，要把 $u_q$ 的上限设小。

## 代码

```cpp
#include <algorithm>

// 复用 2 节的坐标变换和 3 节的 PI
struct CascadeConfig {
    float kpPos;       // 位置环，1/s
    float maxSpeed;    // 最高转速，rad/s
    float maxCurrent;  // 最大电流，A
    float maxVoltage;  // 每个轴的最大电压，V
};

class CascadeController {
public:
    CascadeController(const CascadeConfig& c, float kpSpd, float kiSpd,
                      float kpCur, float kiCur)
        : c_(c), speedPi_(kpSpd, kiSpd, c.maxCurrent),
          idPi_(kpCur, kiCur, c.maxVoltage), iqPi_(kpCur, kiCur, c.maxVoltage) {}

    // 位置环，周期最长。角度为跨圈累计的机械角度，rad
    void positionLoop(float target, float angle) {
        speedRef_ = std::clamp(c_.kpPos * (target - angle), -c_.maxSpeed, c_.maxSpeed);
    }

    // 速度环。speed：滤波后的机械角速度，rad/s
    void speedLoop(float speed, float dt) {
        iqRef_ = speedPi_.update(speedRef_ - speed, dt);
    }

    // 电流环，每个 PWM 周期执行。theta：电角度，rad
    AlphaBeta currentLoop(float ia, float ib, float theta, float dt) {
        const Dq i = park(clarke(ia, ib), theta);
        const Dq u = { idPi_.update(0.0f - i.d, dt), iqPi_.update(iqRef_ - i.q, dt) };
        return inversePark(u, theta);  // 交给 SVPWM
    }

private:
    CascadeConfig c_;
    PI speedPi_, idPi_, iqPi_;
    float speedRef_ = 0.0f, iqRef_ = 0.0f;
};
```
