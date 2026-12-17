/** How a place answers while someone is in the air; the attributes are written by the drag layer. */
export const DROP =
  "transition-[opacity,outline-color,background-color] duration-fast motion-reduce:transition-none data-[can=no]:opacity-35 data-[can=yes]:outline-2 data-[can=yes]:-outline-offset-2 data-[can=yes]:outline-dashed data-[can=yes]:outline-interactive data-over:bg-accent data-over:outline-solid";
/** Who is in the air stays faint where they were. */
export const LIFTED = "data-lifted:opacity-30";
