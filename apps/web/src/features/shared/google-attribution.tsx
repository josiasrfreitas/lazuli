import Image from "next/image";
import type { ReactElement } from "react";

export function GoogleAttribution(): ReactElement {
  return (
    <div className="flex justify-end p-2">
      <Image
        alt="Google Maps"
        src="/icons/google-maps-DarkGray.svg"
        width={98}
        height={18}
        unoptimized
        className="dark:hidden"
      />
      <Image
        alt="Google Maps"
        src="/icons/google-maps-White.svg"
        width={98}
        height={18}
        unoptimized
        className="hidden dark:block"
      />
    </div>
  );
}
