# 2.3 帕克变换

经过克拉克变换，变量减少到两个，但 $i_\alpha$、$i_\beta$ 仍然是正弦量。**帕克变换换到一个跟着转子一起旋转的坐标系里观察电流**：观察者和电流矢量同步旋转，看到的就是静止的矢量，也就是直流量。

![αβ 坐标系与 dq 坐标系的关系](img/park.svg 'd 轴沿转子磁链方向，与 α 轴的夹角是电角度 θ')

## 公式

$$
\begin{bmatrix} i_d \\ i_q \end{bmatrix}
=
\begin{bmatrix}
\cos\theta & \sin\theta \\
-\sin\theta & \cos\theta
\end{bmatrix}
\begin{bmatrix} i_\alpha \\ i_\beta \end{bmatrix}
$$

旋转矩阵是正交矩阵，它的逆就是转置，所以逆变换为：

$$
\begin{bmatrix} u_\alpha \\ u_\beta \end{bmatrix}
=
\begin{bmatrix}
\cos\theta & -\sin\theta \\
\sin\theta & \cos\theta
\end{bmatrix}
\begin{bmatrix} u_d \\ u_q \end{bmatrix}
$$

## d 轴和 q 轴的含义

- **$i_d$** 沿转子磁链方向，只增强或削弱磁场。表贴式电机通常令 $i_d = 0$。
- **$i_q$** 与转子磁链垂直，产生转矩。

对极对数为 $p$、永磁体磁链为 $\psi_f$ 的表贴式电机，转矩与 $i_q$ 成正比：

$$
T_e = \frac{3}{2}\, p\, \psi_f\, i_q
$$

> [!WARNING]
> $\theta$ 是**电角度**，等于机械角度乘以极对数，再减去零点偏移。编码器读到的是机械角度，直接代入会导致电机抖动或反转。

## 代码

```cpp
#include <cmath>

struct Dq { float d, q; };

Dq park(AlphaBeta i, float theta) {
    const float c = std::cos(theta), s = std::sin(theta);
    return { i.alpha * c + i.beta * s, -i.alpha * s + i.beta * c };
}

AlphaBeta inversePark(Dq u, float theta) {
    const float c = std::cos(theta), s = std::sin(theta);
    return { u.d * c - u.q * s, u.d * s + u.q * c };
}
```
