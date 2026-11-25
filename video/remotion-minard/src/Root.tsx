import { Composition, Folder } from "remotion";
import { MinardTikTok, VIDEO_FPS, VIDEO_HEIGHT, VIDEO_WIDTH } from "./Composition";
import { MinardScene } from "./MinardScene";

export const RemotionRoot: React.FC = () => {
  return (
    <>
      <Composition
        id="MinardTikTok"
        component={MinardTikTok}
        durationInFrames={720}
        fps={VIDEO_FPS}
        width={VIDEO_WIDTH}
        height={VIDEO_HEIGHT}
        defaultProps={{}}
      />
      <Folder name="Scenes">
        <Composition
          id="MinardScene"
          component={MinardScene}
          durationInFrames={150}
          fps={VIDEO_FPS}
          width={VIDEO_WIDTH}
          height={VIDEO_HEIGHT}
          defaultProps={{
            name: "Standalone scene preview",
            durationInFrames: 150,
            sceneType: "bands",
            step: 3,
            eyebrow: "01 · TROOP STRENGTH",
            headline: "Ribbon width represents troop numbers",
            body: "Tan marks the advance. Black marks the retreat.",
            detail: "Wider bands represent larger recorded forces.",
          }}
        />
      </Folder>
    </>
  );
};
