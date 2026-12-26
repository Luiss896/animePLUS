import React, { useState } from "react";

import { getMotionChoice, MOTION_CHOICES, setMotionChoice } from "@/renderer/lib/motion";

import { Tabs, TabsList, TabsTrigger } from "./ui/tabs";

/** Animations on, off, or whatever the system asks for. */
export function MotionPicker() {
  const [current, setCurrent] = useState(getMotionChoice);

  return (
    <Tabs
      value={current}
      onValueChange={(value) => {
        const choice = MOTION_CHOICES.find((item) => item.value === value)?.value;
        if (!choice) return;
        setCurrent(choice);
        setMotionChoice(choice);
      }}
    >
      <TabsList aria-label="Animations">
        {MOTION_CHOICES.map((choice) => (
          <TabsTrigger key={choice.value} value={choice.value}>
            {choice.label}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
}
