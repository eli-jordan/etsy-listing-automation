import { type ReactNode, useContext } from "react";
import { createPortal } from "react-dom";
import { HeadAlertSlot } from "./headAlertSlot";
import { ErrorText } from "../../components/ui/ErrorText";

export function HeadAlert({ children }: { children: ReactNode }) {
  const slot = useContext(HeadAlertSlot);
  const alert = (
    <ErrorText inline className="phone:block">
      {children}
    </ErrorText>
  );
  return slot === null ? alert : createPortal(alert, slot);
}
