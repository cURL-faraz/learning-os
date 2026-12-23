"use client";

import { useState } from "react";

export default function Page() {
  const [text] = useState("Private");
  return <p>{text}</p>;
}
