import type { Metadata } from "next";
import { OrdersView } from "./orders-view";

export const metadata: Metadata = { title: "Orders · hush" };
export default function Orders() { return <OrdersView />; }
