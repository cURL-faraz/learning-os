# 3. Boards are generated from one description, without the Excalidraw package

A YAML board description is the single source. Our generator turns it into an `.excalidraw` file (editable in Obsidian) and an SVG for the app, drawn with roughjs, which Excalidraw also uses. In the SVG each stage is a group, so the viewer reveals stages without loading an editor.

Why not Excalidraw's exporter: it needs a browser, is about 47 MB, and its output does not keep element identity for step-by-step reveal.

Consequence: we measure text ourselves using the Excalifont file, and a checker must catch overlap and overflow. Style rules follow Sean Chen's MIT-licensed `waku-agent` board guide.
