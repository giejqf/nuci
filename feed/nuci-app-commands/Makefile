# SPDX-License-Identifier: Apache-2.0
include $(TOPDIR)/rules.mk
NUCI_APP_ID:=commands
NUCI_APP_TITLE:=NuCI app: Custom commands
NUCI_APP_DEPENDS:=+coreutils-timeout
PKG_VERSION:=0.6.0
PKG_RELEASE:=1
include ../nuci-app.mk
define Package/$(PKG_NAME)/conffiles
/etc/config/nuci_commands
endef
$(eval $(call BuildPackage,$(PKG_NAME)))
