// Made-up orders for the push mockup: first names only, invented receipt numbers.
import petCalico from "../../assets/custom-orders/pet-calico-cat.jpg";
import petCollie from "../../assets/custom-orders/pet-border-collie.jpg";
import petFrenchie from "../../assets/custom-orders/pet-french-bulldog.jpg";
import shirtBlueJean from "../../assets/template-cards/folded-blue-jean.jpg";
import type { OrderTone } from "../../../src/api/orders";

export interface Row {
  receipt: number;
  buyer: string;
  custom: boolean;
  item: string;
  thumb: string;
  label: string;
  tone: OrderTone;
  next: string;
  shipBy: string;
  goto?: string;
}

/** The four orders that need the seller this morning, oldest first. */
export const NEEDS_YOU: Row[] = [
  {
    receipt: 4270000101,
    buyer: "Sarah",
    custom: true,
    item: "Western Pet Portrait Tee",
    thumb: petCalico,
    label: "Question",
    tone: "warn",
    next: "Asked about her proof yesterday",
    shipBy: "Dec 11",
    goto: "push-notifications/order",
  },
  {
    receipt: 4270000214,
    buyer: "Tom",
    custom: false,
    item: "Hiking Club Tee",
    thumb: shirtBlueJean,
    label: "Send shipped note",
    tone: "accent",
    next: "Shipped yesterday with USPS",
    shipBy: "Dec 9",
  },
  {
    receipt: 4270000377,
    buyer: "Priya",
    custom: true,
    item: "Metal Pet Portrait Tee",
    thumb: petCollie,
    label: "Proof ready",
    tone: "accent",
    next: "Send Priya her proof",
    shipBy: "Dec 14",
  },
  {
    receipt: 4270000452,
    buyer: "Mei",
    custom: true,
    item: "Western Pet Portrait Tee",
    thumb: petFrenchie,
    label: "Needs photo",
    tone: "warn",
    next: "Her photo is too dark to use",
    shipBy: "Dec 15",
  },
];
