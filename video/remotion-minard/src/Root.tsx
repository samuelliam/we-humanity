import { Composition } from "remotion";
import {
  MinardTikTok,
  VIDEO_DURATION,
  VIDEO_FPS,
  VIDEO_HEIGHT,
  VIDEO_WIDTH,
} from "./Composition";

export const RemotionRoot: React.FC = () => {
  return (
    <Composition
      id="MinardTikTok"
      component={MinardTikTok}
      durationInFrames={VIDEO_DURATION}
      fps={VIDEO_FPS}
      width={VIDEO_WIDTH}
      height={VIDEO_HEIGHT}
      defaultProps={{}}
    />
  );
};
