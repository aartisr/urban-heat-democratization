"""Build an APA 7 (professional paper) Word document from the APA manuscript source.

Pandoc converts the Markdown, including native Word equations and tables. This
script then applies APA 7 page layout: Times New Roman 12 pt, double spacing,
1-inch margins, running head with page number, title page, heading levels,
tables with horizontal rules only, and hanging-indent references.
"""
from __future__ import annotations

import argparse
import tempfile
from pathlib import Path

import pypandoc
from docx import Document
from docx.enum.style import WD_STYLE_TYPE
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_BREAK, WD_LINE_SPACING
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Inches, Pt, RGBColor

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "docs/DEMOCRATIZING_URBAN_HEAT_RESILIENCE_APA.md"
OUTPUT = ROOT / "docs/DEMOCRATIZING_URBAN_HEAT_RESILIENCE_APA.docx"

TITLE = "Democratizing Urban Heat Resilience: An Auditable Spatial-Graph Framework for Turning Heat Evidence Into Public Questions"
RUNNING_HEAD = "DEMOCRATIZING URBAN HEAT RESILIENCE"
AUTHOR = "Aarti Sri Ravikumar"
AFFILIATION = "Independent Researcher, Urban Heat Democratization"
ORCID = "https://orcid.org/0009-0009-9807-5273"
FONT = "Times New Roman"
BLACK = RGBColor(0, 0, 0)


def set_font(style, size=12, bold=False, italic=False):
    style.font.name = FONT
    style.font.size = Pt(size)
    style.font.bold = bold
    style.font.italic = italic
    style.font.color.rgb = BLACK
    rpr = style.element.get_or_add_rPr()
    fonts = rpr.find(qn("w:rFonts"))
    if fonts is None:
        fonts = OxmlElement("w:rFonts")
        rpr.append(fonts)
    for attr in ("w:ascii", "w:hAnsi", "w:eastAsia", "w:cs"):
        fonts.set(qn(attr), FONT)
    for attr in ("w:asciiTheme", "w:hAnsiTheme", "w:eastAsiaTheme", "w:cstheme"):
        if fonts.get(qn(attr)) is not None:
            del fonts.attrib[qn(attr)]


def set_para(style, *, align=WD_ALIGN_PARAGRAPH.LEFT, first=0.0, left=0.0, double=True, keep_next=False):
    pf = style.paragraph_format
    pf.alignment = align
    pf.first_line_indent = Inches(first) if first else Inches(0)
    pf.left_indent = Inches(left)
    pf.space_before = Pt(0)
    pf.space_after = Pt(0)
    pf.line_spacing_rule = WD_LINE_SPACING.DOUBLE if double else WD_LINE_SPACING.SINGLE
    pf.keep_with_next = keep_next


def get_style(doc, name):
    try:
        return doc.styles[name]
    except KeyError:
        return doc.styles.add_style(name, WD_STYLE_TYPE.PARAGRAPH)


def configure_styles(doc):
    for name in ("Normal", "Body Text", "First Paragraph", "Compact"):
        style = get_style(doc, name)
        set_font(style)
        set_para(style, first=0.5 if name in ("Body Text", "First Paragraph") else 0.0, double=name != "Compact")
    set_font(doc.styles["Normal"])
    headings = {
        "Heading 1": dict(align=WD_ALIGN_PARAGRAPH.CENTER, bold=True, italic=False),
        "Heading 2": dict(align=WD_ALIGN_PARAGRAPH.LEFT, bold=True, italic=False),
        "Heading 3": dict(align=WD_ALIGN_PARAGRAPH.LEFT, bold=True, italic=True),
    }
    for name, spec in headings.items():
        style = get_style(doc, name)
        set_font(style, bold=spec["bold"], italic=spec["italic"])
        set_para(style, align=spec["align"], keep_next=True)
    custom = {
        "AbstractText": dict(first=0.0),
        "KeywordsLine": dict(first=0.5),
        "TitleRepeat": dict(align=WD_ALIGN_PARAGRAPH.CENTER, bold=True, keep_next=True),
        "TableNum": dict(bold=True, double=True, keep_next=True),
        "TableTitle": dict(italic=True, double=True, keep_next=True),
        "TableNote": dict(double=True),
        "Reference": dict(left=0.5, first=-0.5),
    }
    for name, spec in custom.items():
        style = get_style(doc, name)
        set_font(style, bold=spec.get("bold", False), italic=spec.get("italic", False))
        set_para(
            style,
            align=spec.get("align", WD_ALIGN_PARAGRAPH.LEFT),
            first=spec.get("first", 0.0),
            left=spec.get("left", 0.0),
            double=spec.get("double", True),
            keep_next=spec.get("keep_next", False),
        )


def add_field(paragraph, instruction):
    def piece(node):
        paragraph.add_run()._r.append(node)

    begin = OxmlElement("w:fldChar")
    begin.set(qn("w:fldCharType"), "begin")
    piece(begin)
    instr = OxmlElement("w:instrText")
    instr.set(qn("xml:space"), "preserve")
    instr.text = f" {instruction} "
    piece(instr)
    separate = OxmlElement("w:fldChar")
    separate.set(qn("w:fldCharType"), "separate")
    piece(separate)
    paragraph.add_run("1")
    end = OxmlElement("w:fldChar")
    end.set(qn("w:fldCharType"), "end")
    piece(end)


def configure_page(doc):
    for section in doc.sections:
        section.page_width, section.page_height = Inches(8.5), Inches(11)
        section.left_margin = section.right_margin = Inches(1)
        section.top_margin = section.bottom_margin = Inches(1)
        header = section.header
        header.is_linked_to_previous = False
        paragraph = header.paragraphs[0]
        paragraph.text = ""
        paragraph.style = doc.styles["Normal"]
        paragraph.paragraph_format.line_spacing_rule = WD_LINE_SPACING.SINGLE
        paragraph.paragraph_format.tab_stops.add_tab_stop(Inches(6.5), alignment=2)
        paragraph.add_run(RUNNING_HEAD + "\t")
        add_field(paragraph, "PAGE")
        for run in paragraph.runs:
            run.font.name = FONT
            run.font.size = Pt(12)


def centered(doc, before, text, bold=False, italic=False):
    paragraph = before.insert_paragraph_before("", style=doc.styles["Normal"])
    paragraph.alignment = WD_ALIGN_PARAGRAPH.CENTER
    run = paragraph.add_run(text)
    run.bold, run.italic = bold, italic
    return paragraph


def build_title_page(doc):
    first = doc.paragraphs[0]
    for _ in range(3):
        first.insert_paragraph_before("", style=doc.styles["Normal"])
    centered(doc, first, TITLE, bold=True)
    first.insert_paragraph_before("", style=doc.styles["Normal"])
    centered(doc, first, AUTHOR)
    centered(doc, first, AFFILIATION)
    first.insert_paragraph_before("", style=doc.styles["Normal"])
    centered(doc, first, "Author Note", bold=True)
    notes = [
        f"{AUTHOR} ORCID: {ORCID}",
        "The author developed the open-source software evaluated in this article.",
        "Correspondence concerning this article may be directed through the project site: https://urban-heat.ai-aarti.com/",
    ]
    for note in notes:
        paragraph = first.insert_paragraph_before(note, style=doc.styles["Normal"])
        paragraph.paragraph_format.first_line_indent = Inches(0.5)


def replace_page_breaks(doc):
    for paragraph in list(doc.paragraphs):
        if paragraph.text.strip() == "{{PAGEBREAK}}":
            following = paragraph._p.getnext()
            paragraph._p.getparent().remove(paragraph._p)
            marker = OxmlElement("w:pageBreakBefore")
            ppr = following.find(qn("w:pPr"))
            if ppr is None:
                ppr = OxmlElement("w:pPr")
                following.insert(0, ppr)
            pstyle = ppr.find(qn("w:pStyle"))
            if pstyle is not None:
                pstyle.addnext(marker)
            else:
                ppr.insert(0, marker)


def set_cell_border(cell, **edges):
    props = cell._tc.get_or_add_tcPr()
    borders = props.find(qn("w:tcBorders"))
    if borders is None:
        borders = OxmlElement("w:tcBorders")
        props.append(borders)
    for edge in ("top", "left", "bottom", "right"):
        node = OxmlElement(f"w:{edge}")
        if edges.get(edge):
            node.set(qn("w:val"), "single")
            node.set(qn("w:sz"), "8")
            node.set(qn("w:color"), "000000")
        else:
            node.set(qn("w:val"), "nil")
        borders.append(node)


def format_tables(doc):
    for table in doc.tables:
        table.autofit = True
        last = len(table.rows) - 1
        for r_index, row in enumerate(table.rows):
            for cell in row.cells:
                set_cell_border(cell, top=r_index == 0, bottom=r_index in (0, last))
                for paragraph in cell.paragraphs:
                    paragraph.style = doc.styles["Compact"]
                    paragraph.paragraph_format.line_spacing_rule = WD_LINE_SPACING.SINGLE
                    for run in paragraph.runs:
                        run.font.name = FONT
                        run.font.size = Pt(11)
                        run.font.color.rgb = BLACK
        tbl_pr = table._tbl.tblPr
        for node in tbl_pr.findall(qn("w:tblStyle")):
            tbl_pr.remove(node)


def keep_abstract_heading(doc):
    for paragraph in doc.paragraphs:
        if paragraph.text.strip() == "Abstract":
            paragraph.style = doc.styles["Heading 1"]


def build(output: Path):
    with tempfile.TemporaryDirectory() as tmp:
        raw = Path(tmp) / "raw.docx"
        pypandoc.convert_file(str(SOURCE), "docx", outputfile=str(raw), extra_args=["--from=markdown+tex_math_dollars"])
        doc = Document(str(raw))
    configure_styles(doc)
    configure_page(doc)
    replace_page_breaks(doc)
    build_title_page(doc)
    format_tables(doc)
    keep_abstract_heading(doc)
    for paragraph in doc.paragraphs:
        for run in paragraph.runs:
            run.font.color.rgb = BLACK
            if paragraph.style.name != "Normal" or run.font.name is None:
                run.font.name = FONT
    core = doc.core_properties
    core.title, core.author, core.subject = TITLE, AUTHOR, "APA 7 manuscript"
    doc.save(str(output))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=OUTPUT)
    args = parser.parse_args()
    build(args.output)
    print(f"Wrote {args.output}")


if __name__ == "__main__":
    main()
