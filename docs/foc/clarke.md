# 2.1 克拉克变换

三相电流满足 $i_a + i_b + i_c = 0$，实际只有两个自由度。**克拉克变换把三个互差 120° 的分量，投影到一组互相垂直的坐标轴 α、β 上**，用两个变量描述同一个电流矢量。

![三相电流矢量投影到 αβ 坐标系](img/clarke.svg '左：abc 坐标系；右：αβ 坐标系，α 轴与 a 相轴线重合')

## 推导

取 α 轴与 a 相轴线重合，β 轴超前 90°。把三相电流分别向两个轴投影：

$$
\begin{bmatrix} i_\alpha \\ i_\beta \end{bmatrix}
= k
\begin{bmatrix}
1 & -\tfrac{1}{2} & -\tfrac{1}{2} \\[4pt]
0 & \tfrac{\sqrt{3}}{2} & -\tfrac{\sqrt{3}}{2}
\end{bmatrix}
\begin{bmatrix} i_a \\ i_b \\ i_c \end{bmatrix}
$$

系数 $k$ 有两种常见取法：

- $k = \tfrac{2}{3}$，**等幅值变换**：变换前后电流幅值相等，算出的 $i_\alpha$ 就是 $i_a$，便于对照示波器。
- $k = \sqrt{\tfrac{2}{3}}$，**等功率变换**：变换前后功率表达式不变，但电流幅值会变。

> [!IMPORTANT]
> 两种取法不能混用。使用等幅值变换时，功率和转矩公式前要乘 $\tfrac{3}{2}$。本教程统一使用等幅值变换。

## 简化

取 $k = \tfrac{2}{3}$，并代入 $i_c = -i_a - i_b$：

$$
\begin{aligned}
i_\alpha &= i_a \\
i_\beta &= \frac{i_a + 2 i_b}{\sqrt{3}}
\end{aligned}
$$

只需要采样两相电流，这也是很多驱动板只装两个采样电阻的原因。

## 代码

```cpp
struct AlphaBeta { float alpha, beta; };

// 等幅值克拉克变换，前提是 ia + ib + ic = 0
AlphaBeta clarke(float ia, float ib) {
    constexpr float INV_SQRT3 = 0.57735027f;
    return { ia, (ia + 2.0f * ib) * INV_SQRT3 };
}
```
