"""Deterministic OOXML fixture, no Word automation."""
import sys
from zipfile import ZipFile, ZipInfo
import sample


def run(t):
    return f"<w:r><w:t>{t}</w:t></w:r>"


def para(s):
    return "<w:p>" + s + "</w:p>"


def heading(level, text):
    return para(f'<w:pPr><w:pStyle w:val="Heading{level}"/></w:pPr>' + run(text))


def link(name, text):
    return para(f'<w:hyperlink w:anchor="{name}">' + run(text) + "</w:hyperlink>")


def mark(i, name, text, end):
    return para(f'<w:bookmarkStart w:id="{i}" w:name="{name}"/>' + run(text)) + para(
        run(end) + f'<w:bookmarkEnd w:id="{i}"/>'
    )


p = sys.argv[1]
sample.make(p)
with ZipFile(p) as z:
    files = {k: z.read(k).decode() for k in z.namelist()}
body = heading(1, "同名章") + mark(1, "起点", "甲章开端", "甲章末段") + link("公式乙", "查看公式")


def catalog(kind, name, title):
    begin = '<w:r><w:fldChar w:fldCharType="begin"/></w:r>'
    instr = rf'<w:r><w:instrText> TOC \h \c "{kind}" </w:instrText></w:r>'
    sep = '<w:r><w:fldChar w:fldCharType="separate"/></w:r>'
    end = '<w:r><w:fldChar w:fldCharType="end"/></w:r>'
    return para(
        begin
        + instr
        + sep
        + f'<w:hyperlink w:anchor="{name}">'
        + run(title)
        + "</w:hyperlink>"
        + end
    )


body += catalog("图", "图乙", "图 8 月相") + catalog("表", "表乙", "表 9 周期")
body += heading(1, "同名章") + para(run("乙章开端")) + heading(2, "对象列表")
body += para(run("阅读顺序校验")) * 24 + mark(2, "公式乙", "E = mc² （式 7）", "公式说明")
body += (
    mark(3, "图乙", "图 8 月相", "插图说明")
    + mark(4, "表乙", "表 9 周期", "表格说明")
    + link("起点", "返回甲章")
)
files[
    "word/document.xml"
] = f'<w:document xmlns:w="{sample.W}"><w:body>{body}<w:sectPr/></w:body></w:document>'
styles = "".join(
    f'<w:style w:type="paragraph" w:styleId="Heading{i}"><w:name w:val="heading {i}"/><w:pPr><w:outlineLvl w:val="{i-1}"/></w:pPr></w:style>'
    for i in (1, 2)
)
files["word/styles.xml"] = sample.STYLES.replace("</w:styles>", styles + "</w:styles>")
with ZipFile(p, "w") as z:
    for k, v in files.items():
        z.writestr(ZipInfo(k), v)
