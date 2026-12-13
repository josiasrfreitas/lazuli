import copyPt from "../../i18n/pt";
import type { AttendanceLocation } from "@lazuli/validators";
export function currentAttendanceLocation(): Promise<AttendanceLocation> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error(copyPt.browserDoesNotProvideLocationAskTeacherRegisterAttendance));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) =>
        resolve({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracy: position.coords.accuracy,
          capturedAt: new Date(position.timestamp).toISOString(),
        }),
      () => reject(new Error(copyPt.weCanTGetLocationAllowTeacherManualRegistration)),
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 0 },
    );
  });
}
export function attendanceTime(value: Date): string {
  return value.toLocaleTimeString("pt-BR", {
    timeZone: "America/Sao_Paulo",
    hour: "2-digit",
    minute: "2-digit",
  });
}
