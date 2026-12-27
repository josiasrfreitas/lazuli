/// <reference types="google.maps" />
"use client";
import { useEffect, useRef, useState } from "react";
import { importLibrary, setOptions } from "@googlemaps/js-api-loader";
import copyPt from "../../i18n/pt";
import type { MapProps } from "./location-map";
import type { SchoolPoint } from "./settings-values";
import type { useLocationMap } from "./use-location-map";

const COUNTRY = { lat: -14, lng: -52 };
const COUNTRY_ZOOM = 3;
const ENTRANCE_ZOOM = 17;
const MAP_PADDING = 72;
let configured = false;

type Layers = {
  map: google.maps.Map;
  pin: google.maps.Marker;
  area: google.maps.Circle;
};

function coordinate(point: SchoolPoint): google.maps.LatLngLiteral {
  return { lat: point.latitude, lng: point.longitude };
}

function focus({ map, area }: Layers, { preview, point }: MapProps): void {
  const bounds = area.getBounds();
  if (point && bounds) map.fitBounds(bounds, MAP_PADDING);
  else {
    const center = preview ?? point;
    map.setCenter(center ? coordinate(center) : COUNTRY);
    map.setZoom(center ? ENTRANCE_ZOOM : COUNTRY_ZOOM);
  }
}

function synchronize({ map, pin, area }: Layers, { point, radius, disabled }: MapProps): void {
  if (point) {
    pin.setPosition(coordinate(point));
    area.setCenter(coordinate(point));
  }
  pin.setDraggable(!disabled);
  pin.setMap(point ? map : null);
  area.setRadius(radius ?? 0);
  area.setMap(point && radius ? map : null);
}

function install(element: HTMLDivElement, latest: { current: MapProps }): Layers {
  const map = new google.maps.Map(element, {
    center: COUNTRY,
    zoom: COUNTRY_ZOOM,
    disableDefaultUI: true,
    clickableIcons: false,
    colorScheme: document.documentElement.classList.contains("dark") ? "DARK" : "LIGHT",
  });
  const color = getComputedStyle(element).getPropertyValue("--interactive").trim();
  const area = new google.maps.Circle({
    strokeColor: color,
    fillColor: color,
    fillOpacity: 0.14,
    strokeWeight: 2,
    clickable: false,
  });
  const pin = new google.maps.Marker({ title: copyPt.schoolEntrance });
  const mark = (position: google.maps.LatLng | null | undefined): void => {
    if (!position || latest.current.disabled) return;
    latest.current.onPoint({ latitude: position.lat(), longitude: position.lng() });
  };
  map.addListener("click", (event: google.maps.MapMouseEvent) => mark(event.latLng));
  pin.addListener("dragend", () => mark(pin.getPosition()));
  element.setAttribute("aria-label", copyPt.schoolMapUseArrowKeysNavigateEnterMarkEntry);
  return { map, pin, area };
}

export function useGoogleMap(
  input: MapProps & { browserKey: string },
): ReturnType<typeof useLocationMap> {
  const latest = useRef(input);
  latest.current = input;
  const container = useRef<HTMLDivElement>(null);
  const layers = useRef<Layers | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  useEffect(() => {
    const element = container.current;
    if (!element || !input.browserKey) {
      setState("error");
      return;
    }
    if (!configured) {
      setOptions({ key: input.browserKey, language: "pt-BR", region: "BR", ["v"]: "quarterly" });
      configured = true;
    }
    let disposed = false;
    function enter(event: KeyboardEvent): void {
      if (event.key !== "Enter" || latest.current.disabled) return;
      if (event.target instanceof Element && event.target.closest("button,a")) return;
      const center = layers.current?.map.getCenter();
      if (center) {
        event.preventDefault();
        latest.current.onPoint({ latitude: center.lat(), longitude: center.lng() });
      }
    }
    void Promise.all([importLibrary("maps"), importLibrary("marker")])
      .then(() => {
        if (disposed) return;
        layers.current = install(element, latest);
        element.addEventListener("keydown", enter);
        setState("ready");
      })
      .catch(() => {
        if (!disposed) setState("error");
      });
    return () => {
      disposed = true;
      element.removeEventListener("keydown", enter);
      if (!layers.current) return;
      const { map, pin, area } = layers.current;
      google.maps.event.clearInstanceListeners(map);
      google.maps.event.clearInstanceListeners(pin);
      pin.setMap(null);
      area.setMap(null);
      layers.current = null;
      element.replaceChildren();
    };
  }, [input.browserKey]);
  useEffect(() => {
    if (layers.current) synchronize(layers.current, latest.current);
  }, [state, input.point?.latitude, input.point?.longitude, input.radius, input.disabled]);
  useEffect(() => {
    if (layers.current) focus(layers.current, latest.current);
  }, [state, input.focusVersion]);
  function zoom(step: number): void {
    const map = layers.current?.map;
    if (map) map.setZoom((map.getZoom() ?? COUNTRY_ZOOM) + step);
  }
  return {
    container,
    state,
    zoomIn: () => zoom(1),
    zoomOut: () => zoom(-1),
    recenter: () => {
      if (layers.current) focus(layers.current, latest.current);
    },
  };
}
