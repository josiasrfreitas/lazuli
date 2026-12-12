import assert from "node:assert/strict";
import { it } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { FileUpload } from "../../src/components/file-upload.js";

function render(props: { fill?: boolean; compact?: boolean }): string {
  return renderToStaticMarkup(
    <FileUpload value={[]} onValueChange={() => {}} maxSize={1024} {...props} />,
  );
}

void it("marks the filling drop area so the styles can stretch it", () => {
  const markup = render({ fill: true });
  assert.match(markup, /data-fill="true"/u);
  assert.match(markup, /class="file-upload__dropzone"/u);
});

void it("keeps the default and the compact picker unmarked", () => {
  assert.doesNotMatch(render({}), /data-fill/u);
  assert.doesNotMatch(render({ compact: true }), /data-fill/u);
});
