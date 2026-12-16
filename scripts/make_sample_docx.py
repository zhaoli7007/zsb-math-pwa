"""生成可下载的示例 Word 题库（含 OMML 公式）及对应 JSON 兜底文件。

运行：python scripts/make_sample_docx.py
依赖：python-docx
"""

from __future__ import annotations

import json
from html import escape
from pathlib import Path

from docx import Document
from docx.oxml import parse_xml
from docx.oxml.ns import nsdecls

ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / "public" / "samples"
OUT_DIR.mkdir(parents=True, exist_ok=True)


def mr(text: str) -> str:
    return f"<m:r><m:t>{escape(text)}</m:t></m:r>"


def m(tag: str, inner: str) -> str:
    return f"<m:{tag}>{inner}</m:{tag}>"


def omath(inner: str):
    return parse_xml(f'<m:oMath {nsdecls("m")}>{inner}</m:oMath>')


def frac(num: str, den: str) -> str:
    return m("f", m("num", num) + m("den", den))


def sup(base: str, power: str) -> str:
    return m("sSup", m("e", base) + m("sup", power))


def sub(base: str, lower: str) -> str:
    return m("sSub", m("e", base) + m("sub", lower))


def paragraph_with_math(doc: Document, parts: list[str | tuple[str, str]]) -> None:
    """parts 中的 str 是普通文本，tuple ("math", omml_inner) 是 OMML 公式。"""
    paragraph = doc.add_paragraph()
    for part in parts:
        if isinstance(part, str):
            paragraph.add_run(part)
        else:
            kind, inner = part
            assert kind == "math"
            paragraph._p.append(omath(inner))


def limit_zero(expr_after: str) -> str:
    return (
        m("limLow", m("e", mr("lim")) + m("lim", mr("x→0")))
        + expr_after
    )


def build_docx() -> None:
    doc = Document()
    doc.add_heading("专升本高等数学 · 示例题库（4 题）", level=1)
    doc.add_paragraph("说明：本文件用于演示 Word 导入与 OMML 公式转换，导入后需在预览校对公司。")

    # 1. 选择题：分式极限 + OMML 分式、上标、函数
    paragraph_with_math(
        doc,
        [
            "1. 当 x 趋于 0 时，极限 ",
            (
                "math",
                limit_zero(
                    frac(
                        mr("sin 3x"),
                        mr("x"),
                    )
                ),
            ),
            " 的值为（　）。",
        ],
    )
    for opt in ["A. 0", "B. 1", "C. 3", "D. 不存在"]:
        doc.add_paragraph(opt)
    doc.add_paragraph(
        "答案：C　解析：当 x 趋于 0 时，sin 3x 与 3x 是等价无穷小，因此极限为 3。　知识点：函数、极限与连续　难度：简单"
    )
    doc.add_paragraph("")

    # 2. 选择题：乘积求导，用 OMML 表示 x^2 e^x
    paragraph_with_math(
        doc,
        [
            "2. 设 y=",
            (
                "math",
                sup(mr("x"), mr("2")) + sup(mr("e"), mr("x")),
            ),
            "，则 y'(1)=（　）。",
        ],
    )
    for opt in ["A. e", "B. 2e", "C. 3e", "D. 4e"]:
        doc.add_paragraph(opt)
    doc.add_paragraph("答案：C")
    doc.add_paragraph("解析：由乘积求导法则，y'=e^x(x^2+2x)，代入 x=1 得 3e。")
    doc.add_paragraph("知识点：一元函数微分学")
    doc.add_paragraph("难度：中等")
    doc.add_paragraph("")

    # 3. 填空题：定积分，nary 与上下标
    integral = m(
        "nary",
        m("naryPr", '<m:chr m:val="∫"/><m:limLoc m:val="subSup"/>')
        + m("sub", mr("0"))
        + m("sup", mr("1"))
        + m("e", mr("2x") + mr("dx")),
    )
    paragraph_with_math(
        doc,
        [
            "3. 计算定积分 ",
            ("math", integral),
            " = ____。",
        ],
    )
    doc.add_paragraph("答案：1")
    doc.add_paragraph("解析：2x 的一个原函数是 x^2，由牛顿—莱布尼茨公式得 1。")
    doc.add_paragraph("知识点：一元函数积分学")
    doc.add_paragraph("难度：简单")
    doc.add_paragraph("")

    # 4. 解答题（最终结果判分）：指数函数积分
    exp_integral = m(
        "nary",
        m("naryPr", '<m:chr m:val="∫"/><m:limLoc m:val="subSup"/>')
        + m("sub", mr("0"))
        + m("sup", mr("1"))
        + m("e", sup(mr("e"), mr("x")) + mr("dx")),
    )
    paragraph_with_math(
        doc,
        [
            "4. 计算定积分 ",
            ("math", exp_integral),
            "，请填写最终结果。",
        ],
    )
    doc.add_paragraph("答案：e-1")
    doc.add_paragraph("解析：e^x 的一个原函数为 e^x，所以原式等于 e-1。")
    doc.add_paragraph("知识点：一元函数积分学")
    doc.add_paragraph("难度：中等")
    doc.add_paragraph("题型：解答题")

    doc.save(OUT_DIR / "sample-questions.docx")


def build_json() -> None:
    payload = {
        "questions": [
            {
                "type": "choice",
                "knowledge_point": "函数、极限与连续",
                "difficulty": "easy",
                "stem_latex": "当 $x \\to 0$ 时，极限 $\\lim_{x\\to 0}\\frac{\\sin 3x}{x}$ 的值为（　）。",
                "options": [
                    {"label": "A", "text": "$0$"},
                    {"label": "B", "text": "$1$"},
                    {"label": "C", "text": "$3$"},
                    {"label": "D", "text": "不存在"},
                ],
                "answer_latex": "C",
                "analysis_latex": "当 $x\\to0$ 时，$\\sin 3x\\sim 3x$，所以 $\\lim_{x\\to0}\\frac{\\sin 3x}{x}=3$。",
            },
            {
                "type": "blank",
                "knowledge_point": "一元函数微分学",
                "difficulty": "medium",
                "stem_latex": "设 $y=x^{2}e^{x}$，则 $y'(1)=\\underline{\\hspace{2em}}$。",
                "options": [],
                "answer_latex": "3e",
                "analysis_latex": "$y'=e^{x}(x^{2}+2x)$，代入 $x=1$ 得 $y'(1)=3e$。",
            },
        ]
    }
    (OUT_DIR / "sample-questions.json").write_text(
        json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )


if __name__ == "__main__":
    build_docx()
    build_json()
    print("已生成 public/samples/sample-questions.docx 与 sample-questions.json")
