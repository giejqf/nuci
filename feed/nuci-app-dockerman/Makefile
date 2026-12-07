# SPDX-License-Identifier: Apache-2.0
include $(TOPDIR)/rules.mk
NUCI_APP_ID:=dockerman
NUCI_APP_TITLE:=NuCI app: Docker management
NUCI_APP_DEPENDS:=+dockerd +curl +coreutils-timeout +ucode-mod-socket
PKG_VERSION:=0.6.0
PKG_RELEASE:=1
include ../nuci-app.mk
define Package/$(PKG_NAME)/conffiles
/etc/config/nuci_docker
endef

define Package/$(PKG_NAME)/prerm
#!/bin/sh
[ -n "$${IPKG_INSTROOT}" ] || /usr/libexec/nuci/docker-controller remove || exit 1
exit 0
endef

$(eval $(call BuildPackage,$(PKG_NAME)))
