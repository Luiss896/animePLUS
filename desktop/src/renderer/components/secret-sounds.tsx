import React, { useState } from "react";

import {
  getSecretVolume,
  setSecretVolume,
} from "@/renderer/components/easter-eggs/easter-egg-sound";
import { rangeFill } from "@/renderer/lib/utils";

import { Button } from "./ui/button";

/** Volume of the easter eggs, and the folder where the person puts their own sounds. */
export function SecretSounds() {
  const [volume, setVolume] = useState(getSecretVolume);

  return (
    <>
      <input
        type="range"
        min={0}
        max={100}
        step={5}
        value={volume}
        onChange={(event) => {
          const value = Number(event.target.value);
          setVolume(value);
          setSecretVolume(value);
        }}
        aria-label="Volume of the secrets"
        className="oa-range !w-32"
        style={rangeFill(volume, 0, 100)}
      />
      <Button variant="outline" onClick={() => void window.easterEggs.openFolder()}>
        Open folder
      </Button>
    </>
  );
}
