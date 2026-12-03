import sys
from df.enhance import enhance, init_df, load_audio, save_audio
model, st, _ = init_df()
audio, _ = load_audio(sys.argv[1], sr=st.sr())
out = enhance(model, st, audio)
save_audio(sys.argv[2], out, st.sr())
