# 2.2 克拉克逆变换

控制器算出的是 αβ 坐标系下的电压，而逆变器需要三相电压。**逆变换把 αβ 矢量重新投影回 a、b、c 三个轴**。

由上一节的等幅值变换反解，得到：

$$
\begin{aligned}
u_a &= u_\alpha \\
u_b &= -\frac{1}{2}u_\alpha + \frac{\sqrt{3}}{2}u_\beta \\
u_c &= -\frac{1}{2}u_\alpha - \frac{\sqrt{3}}{2}u_\beta
\end{aligned}
$$

三式相加恒为零，与星形接法的约束一致。

## 代码

```cpp
struct Abc { float a, b, c; };

Abc inverseClarke(float alpha, float beta) {
    constexpr float SQRT3_2 = 0.86602540f;
    return {
        alpha,
        -0.5f * alpha + SQRT3_2 * beta,
        -0.5f * alpha - SQRT3_2 * beta,
    };
}
```
