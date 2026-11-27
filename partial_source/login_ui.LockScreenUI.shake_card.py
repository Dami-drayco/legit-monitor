# Decompiled function fragment. Requires its original module context.
def shake_card(self, count):
    if count <= 0:
        self.center_card.place(relx=0.5, rely=0.5, anchor='center')
        return None
    if count % 2 == 0:
        offset = 0.005
    else:
        offset = -0.005
    self.center_card.place(relx=0.5 + offset, rely=0.5, anchor='center')
    self.root.after(50, self.shake_card, count - 1)
    return None
