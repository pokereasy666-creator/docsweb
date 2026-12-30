# 3 写作语法

正文使用标准 Markdown，段落自动首行缩进两字。以下是本站额外支持的写法。

## 链接

链接和图片都写成**相对当前文件**的路径，在 VS Code、Typora 和 GitHub 上也能直接点开：

```markdown
见 [克拉克变换](../foc/clarke.md)
```

## 图片

图片单独占一段时自动居中，引号里的文字显示为图注，点击可以放大：

```markdown
![图片说明](img/clarke.svg '显示在图片下方的图注')
```

引号里还可以加两个选项：

- `:size=180`：宽度 180 像素。
- `:class=right` 或 `:class=left`：图片浮动到一侧，文字环绕，适合人物照片和小图。

```markdown
![星形接法](img/star.svg '星形接法 :class=right :size=180')
```

深色模式下，SVG 图会自动反转明暗，照片等其他格式保持原样。画示意图时优先用透明背景的 SVG。

## 公式

行内公式写在一对 `$` 之间，例如 `$e^{j\theta}$` 显示为 $e^{j\theta}$。独立公式写在一对 `$$` 之间，前后各空一行：

```markdown
$$
\boldsymbol{i}_s = i_\alpha + j\,i_\beta
$$
```

$$
\boldsymbol{i}_s = i_\alpha + j\,i_\beta
$$

语法是 LaTeX，支持的命令见 [KaTeX 文档](https://katex.org/docs/supported)。需要显示美元符号本身时写 `\$`。

## 代码

代码块写上语言名才有高亮，鼠标移上去会出现复制按钮：

````markdown
```python
print("hello")
```
````

已启用 C、C++、Python、MATLAB、Bash、JSON、Markdown、JavaScript、HTML 和 CSS。要增加语言，在 `scripts/vendor.mjs` 和 `docs/index.html` 里各加一行，再执行 `npm run vendor`。

## 提示框

```markdown
> [!NOTE]
> 补充说明
```

把 `NOTE` 换成下面的类型，颜色随之改变：

> [!NOTE]
> `NOTE`：补充说明

> [!TIP]
> `TIP`：技巧

> [!IMPORTANT]
> `IMPORTANT`：关键信息

> [!WARNING]
> `WARNING`：容易出错的地方

> [!CAUTION]
> `CAUTION`：可能造成损坏的操作
